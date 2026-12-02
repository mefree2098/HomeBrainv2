/* eslint-disable no-console */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const WhisperConfig = require('../models/WhisperConfig');

const AVAILABLE_MODELS = [
  { name: 'tiny',     sizeLabel: '~75 MB',  languages: ['multi'], notes: 'Fastest, lowest accuracy' },
  { name: 'base',     sizeLabel: '~142 MB', languages: ['multi'], notes: 'Good compromise for simple commands' },
  { name: 'small',    sizeLabel: '~466 MB', languages: ['multi'], notes: 'Recommended starting point for most hosts' },
  { name: 'small.en', sizeLabel: '~466 MB', languages: ['en'],    notes: 'English-optimized variant' },
  { name: 'medium',   sizeLabel: '~1.5 GB', languages: ['multi'], notes: 'Highest accuracy, heaviest resource usage' }
];

const PYTHON_BIN = process.env.WHISPER_PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');
const SERVER_SCRIPT = path.join(__dirname, '..', 'scripts', 'whisper_server.py');
const DOWNLOAD_SCRIPT = path.join(__dirname, '..', 'scripts', 'download_whisper_model.py');
const DEFAULT_MODEL_DIR = path.join(__dirname, '..', 'data', 'whisper', 'models');
const LOG_LIMIT = 500;
const COMMAND_OUTPUT_LIMIT_BYTES = Math.max(
  16 * 1024,
  Number.parseInt(process.env.WHISPER_COMMAND_OUTPUT_LIMIT_BYTES, 10) || 256 * 1024
);
const STARTUP_READY_TIMEOUT_MS = Math.max(
  5_000,
  Number.parseInt(process.env.WHISPER_STARTUP_READY_TIMEOUT_MS, 10) || 60_000
);

// Default LD paths that make Jetson happy (CT2 in /usr/local/lib; CUDA in /usr/local/cuda*/lib64)
const DEFAULT_LD_LIBRARY_PATHS = [
  '/usr/local/lib',
  '/usr/local/cuda/lib64',
  '/usr/local/cuda-12/lib64',
  '/usr/local/cuda-12.6/lib64',
  '/usr/lib/aarch64-linux-gnu',
];

function ensureDirectory(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
  return dirPath;
}

function pcmToWav(pcmBuffer, sampleRate, channels, bitsPerSample = 16) {
  if (!Buffer.isBuffer(pcmBuffer)) throw new Error('Audio data must be a Buffer');
  const header = Buffer.alloc(44);
  const subchunk2Size = pcmBuffer.length;
  const chunkSize = 36 + subchunk2Size;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  header.write('RIFF', 0);
  header.writeUInt32LE(chunkSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(subchunk2Size, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function formatSpawnError(command, args, error) {
  return new Error(`Failed to execute ${command} ${args.join(' ')}: ${error.message || error}`);
}

function normalizeExecutable(command) {
  const executable = typeof command === 'string' ? command.trim() : '';
  if (!executable || executable.length > 4096 || executable.includes('\0') || executable.includes('\n') || executable.includes('\r')) {
    throw new Error('Command executable is invalid');
  }
  if (!executable.includes('/') && !executable.includes('\\')) {
    for (const character of executable) {
      const allowed = (character >= 'a' && character <= 'z')
        || (character >= 'A' && character <= 'Z')
        || (character >= '0' && character <= '9')
        || ['-', '_', '.', '+'].includes(character);
      if (!allowed) throw new Error('Command executable is invalid');
    }
  }
  return executable;
}

function normalizeCommandArguments(args) {
  if (!Array.isArray(args) || args.length > 256) throw new Error('Command arguments are invalid');
  return args.map((argument) => {
    const value = String(argument);
    if (value.length > 64 * 1024 || value.includes('\0')) throw new Error('Command argument is invalid');
    return value;
  });
}

function createBoundedTextBuffer(limitBytes = COMMAND_OUTPUT_LIMIT_BYTES) {
  const maxBytes = Math.max(1024, Number.parseInt(limitBytes, 10) || COMMAND_OUTPUT_LIMIT_BYTES);
  const chunks = [];
  let totalBytes = 0;
  let truncated = false;

  return {
    append(chunk) {
      const text = chunk.toString();
      const chunkBytes = Buffer.byteLength(text);
      chunks.push(text);
      totalBytes += chunkBytes;

      while (totalBytes > maxBytes && chunks.length > 0) {
        truncated = true;
        const overflow = totalBytes - maxBytes;
        const firstChunk = chunks[0];
        const firstBytes = Buffer.byteLength(firstChunk);

        if (firstBytes <= overflow) {
          chunks.shift();
          totalBytes -= firstBytes;
          continue;
        }

        chunks[0] = Buffer.from(firstChunk).subarray(overflow).toString();
        totalBytes = maxBytes;
      }
    },

    value() {
      const output = chunks.join('');
      return truncated
        ? `[output truncated to last ${Math.round(maxBytes / 1024)} KiB]\n${output}`
        : output;
    }
  };
}

function dedupePath(list) {
  const seen = new Set();
  return list.filter(p => {
    if (!p) return false;
    if (seen.has(p)) return false;
    seen.add(p);
    return fs.existsSync(p);
  });
}

class WhisperRuntime {
  constructor({ modelName, modelDir, device, computeType }) {
    this.modelName = modelName;
    this.modelDir = modelDir;
    this.device = device;
    this.computeType = computeType;
    this.child = null;
    this.stdoutBuffer = '';
    this.logBuffer = [];
    this.pending = new Map();
    this.lastExitMessage = null;
  }

  async start(preload = true) {
    if (this.child) return;

    ensureDirectory(this.modelDir);

    return new Promise((resolve, reject) => {
      let resolved = false;
      const args = [
        SERVER_SCRIPT,
        '--model', this.modelName,
        '--model-dir', this.modelDir,
        '--device', this.device,
        '--compute-type', this.computeType
      ];
      if (preload) args.push('--preload');

      // Build LD_LIBRARY_PATH for the Python child
      const cudaHome = WhisperService._staticResolveCudaHome();
      const ldPaths = dedupePath([
        ...(process.env.LD_LIBRARY_PATH ? process.env.LD_LIBRARY_PATH.split(':') : []),
        ...DEFAULT_LD_LIBRARY_PATHS,
        cudaHome && path.join(cudaHome, 'lib64'),
      ]);

      const childEnv = {
        ...process.env,
        WHISPER_DEVICE: this.device,
        WHISPER_COMPUTE_TYPE: this.computeType,
        LD_LIBRARY_PATH: ldPaths.join(':')
      };
      if (this.device === 'cuda' && childEnv.CUDA_VISIBLE_DEVICES === undefined) {
        childEnv.CUDA_VISIBLE_DEVICES = process.env.WHISPER_CUDA_VISIBLE_DEVICES ?? '0';
      }

      this.lastExitMessage = null;
      this.child = spawn(PYTHON_BIN, args, { env: childEnv, stdio: ['pipe', 'pipe', 'pipe'] });

      this.child.once('spawn', () => {
        resolved = true;
        this._attachListeners();
        resolve();
      });

      this.child.once('error', (error) => { if (!resolved) reject(error); });

      this.child.stderr.on('data', (data) => {
        const text = data.toString();
        this._pushLog(text.trim());
      });

      this.child.on('exit', (code, signal) => {
        const message = `Whisper runtime exited with code ${code} signal ${signal}`;
        this.lastExitMessage = message;
        this._pushLog(message);
        this.child = null;
        if (!resolved) { reject(new Error(message)); resolved = true; }
        for (const [, entry] of this.pending) entry.reject(new Error('Whisper runtime stopped'));
        this.pending.clear();
      });
    });
  }

  _attachListeners() {
    if (!this.child) return;
    this.child.stdout.on('data', (chunk) => {
      this.stdoutBuffer += chunk.toString();
      let newlineIndex;
      while ((newlineIndex = this.stdoutBuffer.indexOf('\n')) !== -1) {
        const line = this.stdoutBuffer.slice(0, newlineIndex);
        this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
        this._handleMessage(line);
      }
    });
  }

  _handleMessage(line) {
    if (!line.trim()) return;
    let payload;
    try { payload = JSON.parse(line); }
    catch { this._pushLog(`Failed to parse whisper line: ${line}`); return; }

    const { id } = payload;
    if (!id || !this.pending.has(id)) return;

    const entry = this.pending.get(id);
    clearTimeout(entry.timeout);
    this.pending.delete(id);

    if (payload.success === false) {
      if (payload.details) {
        this._pushLog(`Whisper runtime error details:\n${String(payload.details)}`);
      }
      entry.reject(new Error(payload.error || 'Whisper transcription failed'));
    } else {
      entry.resolve(payload);
    }
  }

  _pushLog(line) {
    const entries = line.split('\n').map(s => s.trim()).filter(Boolean);
    for (const entry of entries) {
      this.logBuffer.push(`[${new Date().toISOString()}] ${entry}`);
      if (this.logBuffer.length > LOG_LIMIT) this.logBuffer.shift();
    }
  }

  async stop(signal = 'SIGTERM') {
    if (!this.child) return;
    try { await this._send({ action: 'shutdown' }, 3000); }
    catch { this.child.kill(signal); }
  }

  async transcribe({ file, language, vadFilter = true, beamSize = null }) {
    if (!this.child) throw new Error('Whisper runtime is not running');
    const parsedBeamSize = Number.parseInt(String(beamSize ?? ''), 10);
    const effectiveBeamSize = Number.isFinite(parsedBeamSize) && parsedBeamSize > 0
      ? Math.min(parsedBeamSize, 10)
      : null;

    return this._send({
      action: 'transcribe',
      id: crypto.randomUUID(),
      file,
      language,
      vad_filter: Boolean(vadFilter),
      ...(effectiveBeamSize ? { beam_size: effectiveBeamSize } : {})
    }, 60_000)
      .then((payload) => {
        const info = payload?.info || {};
        if (info.compute_type) this.computeType = info.compute_type;
        if (info.device) this.device = info.device;
        if (info.compute_type && !payload.compute_type) payload.compute_type = info.compute_type;
        if (info.device && !payload.device) payload.device = info.device;
        return payload;
      });
  }

  async status() {
    if (!this.child) return { running: false, model: null, computeType: null, device: null };
    try {
      return await this._requestStatus(2000);
    } catch {
      const stillAlive = this.child && this.child.exitCode === null && !this.child.killed;
      return {
        running: stillAlive,
        model: stillAlive ? this.modelName : null,
        computeType: stillAlive ? this.computeType : null,
        device: stillAlive ? this.device : null
      };
    }
  }

  async waitUntilReady(timeoutMs = STARTUP_READY_TIMEOUT_MS) {
    const deadline = Date.now() + Math.max(1_000, Number(timeoutMs) || STARTUP_READY_TIMEOUT_MS);
    let lastError = null;

    while (Date.now() < deadline) {
      if (!this.child) {
        throw new Error(this.lastExitMessage || 'Whisper runtime exited before reporting ready');
      }

      const remaining = Math.max(250, deadline - Date.now());
      try {
        return await this._requestStatus(Math.min(2_000, remaining));
      } catch (error) {
        lastError = error;
        if (!this.child) {
          throw new Error(this.lastExitMessage || error.message || 'Whisper runtime exited before reporting ready');
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }

    const detail = lastError?.message ? `: ${lastError.message}` : '';
    throw new Error(`Whisper runtime did not report ready within ${timeoutMs}ms${detail}`);
  }

  async _requestStatus(timeoutMs = 2000) {
    if (!this.child) throw new Error('Whisper runtime is not running');
    const response = await this._send({ action: 'status', id: crypto.randomUUID() }, timeoutMs);
    const resolvedCompute = response?.compute_type || this.computeType || null;
    const resolvedDevice  = response?.device || this.device || null;
    this.computeType = resolvedCompute || this.computeType;
    this.device = resolvedDevice || this.device;
    return { running: true, model: response.model, computeType: resolvedCompute, device: resolvedDevice };
  }

  _send(payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (!this.child || !this.child.stdin.writable) return reject(new Error('Whisper runtime is not running'));
      const id = payload.id || crypto.randomUUID();
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Whisper runtime request timed out'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timeout });
      try { this.child.stdin.write(`${JSON.stringify({ ...payload, id })}\n`); }
      catch (error) { clearTimeout(timeout); this.pending.delete(id); reject(error); }
    });
  }
}

class WhisperService {
  constructor() {
    this.runtime = null;
    this.initializing = null;
    this.noCudnnRepairPromise = null;
    this.noCudnnRepairAttemptedAt = 0;
    this.lastAutoInstallFailureAt = 0;
    this.lastAutoInstallFailureMessage = null;
  }

  static _staticResolveCudaHome() {
    const candidates = [
      process.env.WHISPER_CUDA_HOME,
      process.env.CUDA_HOME,
      '/usr/local/cuda-12.6',
      '/usr/local/cuda-12',
      '/usr/local/cuda'
    ];
    return candidates.find((p) => p && fs.existsSync(p)) || null;
  }

  async _detectDependencies() {
    const config = await this._getConfig();
    let ok = false;
    try {
      await this._runCommand(PYTHON_BIN, ['-c', 'import importlib; importlib.import_module("faster_whisper")']);
      ok = true;
    } catch {
      ok = false;
    }
    if (ok && this._hasCudaSupport()) {
      const cudaOk = await this._verifyCudaRuntime();
      ok = cudaOk;
    }
    if (ok !== !!config.isInstalled) {
      config.isInstalled = ok;
      await config.save();
    }
    return ok;
  }

  async initialize() {
    const config = await this._getConfig();
    if (!config.modelDirectory) {
      config.modelDirectory = DEFAULT_MODEL_DIR;
      await config.save();
    }

    if (!config.autoStart && config.serviceStatus !== 'installing') {
      // Importing the speech and CUDA libraries can allocate hundreds of MiB.
      // Verify a stopped installation when it is queried or used.
      this.dependencyCheckDeferred = true;
      return;
    }
    // A successful model start already verifies the installed Python and GPU
    // libraries. Avoid importing them in probe processes before the worker.
    const startKnownInstallation = config.autoStart && config.isInstalled && config.serviceStatus !== 'installing';
    const installed = startKnownInstallation || await this._detectDependencies();
    if (config.serviceStatus === 'installing') {
      config.serviceStatus = installed ? 'stopped' : 'error';
      if (!installed && !config.lastError?.message) {
        config.lastError = {
          message: 'Previous Whisper install did not complete. Re-run Install Dependencies.',
          timestamp: new Date()
        };
      }
      await config.save();
    }
    if (config.autoStart) {
      try {
        if (!installed) {
          console.log('Whisper Service: Dependencies not yet installed, skipping auto-start');
        } else {
          await this.startService();
        }
      } catch (error) {
        if (startKnownInstallation) await this._detectDependencies();
        await config.setError(error.message);
        console.error('Failed to auto-start Whisper service:', error.message);
      }
    }
  }

  async _getConfig() {
    const config = await WhisperConfig.getConfig();
    if (!config.modelDirectory) {
      config.modelDirectory = DEFAULT_MODEL_DIR;
      await config.save();
    }
    return config;
  }

  _resolveComputeCandidates(requested = 'auto', device = 'auto') {
    const normalized = (requested || 'auto').toLowerCase();
    const preferGpu = device === 'cuda';
    const candidates = [];
    const add = (v) => { if (v && !candidates.includes(v)) candidates.push(v); };

    if (normalized === 'auto' || normalized === 'default') {
      if (preferGpu) { add('float16'); add('int8_float16'); add('float32'); add('int8'); }
      // The current Jetson CTranslate2 CPU build reports int8 as unsupported
      // and falls back only after a failed process start. Prefer its proven
      // float32 path; conventional CPU builds still prefer int8.
      else if (this._isJetson()) { add('float32'); add('int8'); }
      else { add('int8'); add('float32'); }
      add('auto');
    } else {
      add(normalized);
      if (preferGpu && normalized !== 'float16') add('float16');
      if (preferGpu && normalized !== 'int8_float16') add('int8_float16');
      add('int8');
      if (normalized !== 'float32') add('float32');
      add('auto');
    }
    return candidates;
  }

  _isJetson() {
    return (os.platform() === 'linux' && os.arch() === 'arm64' && fs.existsSync('/etc/nv_tegra_release'));
  }

  _isFalsyFlag(value) {
    return ['0', 'false', 'off', 'no'].includes(String(value ?? '').trim().toLowerCase());
  }

  _isTruthyFlag(value) {
    return ['1', 'true', 'on', 'yes'].includes(String(value ?? '').trim().toLowerCase());
  }

  _requestedWithCudnn() {
    // Upstream CTranslate2 (>=4.6.3) switched to CUDA-native Conv1d and
    // made cuDNN optional/default-off to avoid runtime compatibility issues.
    return !this._isFalsyFlag(process.env.WHISPER_CT2_WITH_CUDNN ?? '0');
  }

  _shouldAutoDisableCudnnOnFailure() {
    if (this._isFalsyFlag(process.env.WHISPER_AUTO_DISABLE_CUDNN_ON_FAILURE ?? '1')) {
      return false;
    }
    return this._isJetson();
  }

  _parsePositiveInt(value, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return fallback;
  }

  _isGpuOnlyRequested() {
    if (this._isTruthyFlag(process.env.WHISPER_GPU_ONLY ?? '0')) {
      return true;
    }
    if (this._isFalsyFlag(process.env.WHISPER_ALLOW_CPU_FALLBACK ?? '1')) {
      return true;
    }
    return false;
  }

  _getAutoInstallRetryCooldownMs() {
    const defaultMs = this._isJetson() ? 10 * 60 * 1000 : 2 * 60 * 1000;
    return this._parsePositiveInt(process.env.WHISPER_AUTO_INSTALL_RETRY_COOLDOWN_MS, defaultMs);
  }

  _getRecentAutoInstallFailureMessage() {
    const detail = (this.lastAutoInstallFailureMessage || '').trim();
    if (detail) {
      return detail;
    }
    return 'Whisper dependencies are not installed yet (automatic install failed)';
  }

  _hasCudaSupport() {
    if (process.env.WHISPER_DISABLE_CUDA === '1') return false;
    if (this._isJetson()) return true;
    if (process.platform === 'linux') {
      try {
        const res = spawnSync('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], { stdio: 'ignore' });
        if (res && res.status === 0) return true;
      } catch { /* ignore */ }
    }
    if (fs.existsSync('/usr/local/cuda') || fs.existsSync('/usr/local/cuda-12') || fs.existsSync('/usr/local/cuda-12.6')) {
      return true;
    }
    return false;
  }

  _resolveDeviceCandidates(preference = 'auto') {
    const normalized = (preference || 'auto').toLowerCase();
    const hasCuda = this._hasCudaSupport();
    const candidates = [];
    const add = (v) => { if (v && !candidates.includes(v)) candidates.push(v); };

    if (normalized === 'cpu') {
      add('cpu');
      return candidates;
    }

    if (normalized === 'cuda') {
      if (hasCuda) {
        add('cuda');
      } else {
        console.warn('Whisper Service: CUDA requested but no CUDA support detected; using CPU.');
        add('cpu');
      }
      return candidates;
    }

    if (normalized === 'auto' || normalized === 'default') {
      if (hasCuda) add('cuda');
      add('auto');
      add('cpu');
    } else {
      add(normalized);
      if (normalized !== 'cuda' && hasCuda) add('cuda');
      if (normalized !== 'auto') add('auto');
      add('cpu');
    }
    return candidates;
  }

  _getCudaArch() {
    const raw = String(process.env.CT2_CUDA_ARCH || (this._isJetson() ? '8.7' : '')).trim();
    if (!raw) {
      return null;
    }
    if (/^\d{2}$/.test(raw)) {
      return `${raw[0]}.${raw[1]}`;
    }
    return raw;
  }

  _augmentedEnv() {
    const env = { ...process.env };
    const cudaHome = WhisperService._staticResolveCudaHome();
    const ldParts = [
      ...(env.LD_LIBRARY_PATH ? env.LD_LIBRARY_PATH.split(':') : []),
      ...DEFAULT_LD_LIBRARY_PATHS,
      cudaHome && path.join(cudaHome, 'lib64')
    ];
    env.LD_LIBRARY_PATH = dedupePath(ldParts).join(':');
    if (cudaHome) {
      env.CUDA_HOME = cudaHome;
      env.CUDA_TOOLKIT_ROOT_DIR = cudaHome;
      env.PATH = [path.join(cudaHome, 'bin'), env.PATH || ''].filter(Boolean).join(':');
    }
    return env;
  }

  async _verifyCudaRuntime() {
    if (!this._hasCudaSupport()) return false;

    try {
      const result = await this._runCommand(
        PYTHON_BIN,
        ['-c',
         // Convert the set to a list; also report device count
         'import json,ctranslate2 as ct2; ' +
         'types=list(ct2.get_supported_compute_types("cuda")); ' +
         'print(json.dumps({"v":getattr(ct2,"__version__",None), "types":types, "devices":ct2.get_cuda_device_count()}))'
        ],
        { cwd: process.cwd(), env: this._augmentedEnv() }
      );
      const line = (result?.stdout || '').trim().split(/\r?\n/).pop() || '{}';
      const obj = JSON.parse(line);
      const types = Array.isArray(obj.types) ? obj.types : [];
      const devices = typeof obj.devices === 'number' ? obj.devices : 0;
      if (!types.length || devices < 1) throw new Error('CUDA present but no compute types or devices detected');
      console.log(`Whisper Service: CUDA devices=${devices} compute types=${types.join(', ')} (ct2 ${obj.v || 'unknown'})`);
      return true;
    } catch (error) {
      console.warn('Whisper Service: CUDA verification failed. Falling back to CPU. Details:', error.message);
      if (error.stdout?.trim()) console.warn(`Whisper Service: CUDA verification stdout:\n${error.stdout.trim().slice(0, 2000)}`);
      if (error.stderr?.trim()) console.warn(`Whisper Service: CUDA verification stderr:\n${error.stderr.trim().slice(0, 2000)}`);
      return false;
    }
  }

  async _buildCTranslate2FromSource({ withCudnn = true } = {}) {
    const ensureTool = async (name, command, args, installHint) => {
      try { await this._runCommand(command, args, { cwd: process.cwd() }); }
      catch { throw new Error(`${name} is required to build CTranslate2 but is not available. Install it (e.g., ${installHint}).`); }
    };

    await ensureTool('cmake', 'cmake', ['--version'], 'sudo apt-get install cmake');
    await ensureTool('ninja', 'ninja', ['--version'], 'sudo apt-get install ninja-build');
    await ensureTool('python build module', PYTHON_BIN, ['-m', 'pip', '--version'], 'sudo apt-get install python3-pip');

    const sourceRoot = path.join(os.tmpdir(), 'ctranslate2-src');
    const requestedRef = String(process.env.WHISPER_CT2_GIT_REF || 'v4.7.1').trim();
    console.log(`Whisper Service: Preparing CTranslate2 source in ${sourceRoot}`);
    await fs.promises.rm(sourceRoot, { recursive: true, force: true });

    let cloned = false;
    if (requestedRef) {
      try {
        await this._runCommand('git', [
          'clone',
          '--recursive',
          '--depth', '1',
          '--branch', requestedRef,
          '--single-branch',
          'https://github.com/OpenNMT/CTranslate2.git',
          sourceRoot
        ]);
        cloned = true;
        console.log(`Whisper Service: Cloned CTranslate2 ref=${requestedRef}`);
      } catch (error) {
        console.warn(
          `Whisper Service: failed to clone CTranslate2 ref=${requestedRef} (${error.message}); falling back to default branch.`
        );
      }
    }

    if (!cloned) {
      await this._runCommand('git', ['clone', '--recursive', 'https://github.com/OpenNMT/CTranslate2.git', sourceRoot]);
      console.log('Whisper Service: Cloned CTranslate2 default branch.');
    }

    const buildDir = path.join(sourceRoot, 'build');
    await fs.promises.mkdir(buildDir, { recursive: true });

    const buildEnv = this._augmentedEnv(); // includes CUDA paths + LD_LIBRARY_PATH
    const installPrefix = (process.getuid && process.getuid() === 0)
      ? '/usr/local'
      : path.join(os.homedir(), '.local', 'ctranslate2');

    console.log(`Whisper Service: Building CTranslate2 with CUDA backend (cuDNN ${withCudnn ? 'enabled' : 'disabled'})`);

    const cmakeArgs = [
      '-G','Ninja','..',
      '-DCMAKE_BUILD_TYPE=Release',
      '-DWITH_CUDA=ON',
      `-DWITH_CUDNN=${withCudnn ? 'ON' : 'OFF'}`,
      `-DCUDA_ARCH_LIST=${this._getCudaArch() || 'Auto'}`,
      '-DOPENMP_RUNTIME=COMP',
      '-DCUDA_DYNAMIC_LOADING=ON',
      '-DWITH_FLASH_ATTN=OFF',
      '-DWITH_MKL=OFF',
      '-DWITH_DNNL=OFF',
      '-DWITH_OPENBLAS=ON',
      '-DBUILD_CLI=OFF',
      `-DCMAKE_INSTALL_PREFIX=${installPrefix}`,
    ];

    console.log('Whisper Service: Configuring CTranslate2 (cmake)');
    await this._runCommand('cmake', cmakeArgs, { cwd: buildDir, env: buildEnv });

    const defaultJobs = this._isJetson()
      ? 1
      : Math.max(1, Array.isArray(os.cpus()) ? os.cpus().length : 4);
    const jobs = this._parsePositiveInt(process.env.WHISPER_CT2_BUILD_JOBS, defaultJobs).toString();
    console.log(`Whisper Service: Building CTranslate2 (ninja -j${jobs})`);
    await this._runCommand('ninja', ['-j', jobs], {
      cwd: buildDir,
      env: buildEnv,
      streamOutput: true,
      streamPrefix: 'Whisper Service [ct2/ninja]'
    });

    // Install the C++ library/headers to installPrefix (no sudo required)
    console.log('Whisper Service: Installing CTranslate2 C++ artifacts');
    await this._runCommand('ninja', ['install'], {
      cwd: buildDir,
      env: buildEnv,
      streamOutput: true,
      streamPrefix: 'Whisper Service [ct2/install]'
    });

    // Make sure the runtime can find the new lib if it’s under ~/.local/ctranslate2
    try {
      await this._runCommand('sudo', ['ldconfig'], { env: buildEnv }); // best-effort; non-fatal if it fails
    } catch { /* ignore */ }

    // Build + install Python wheel WITHOUT build isolation so pybind11 is honored
    const pythonDir = path.join(sourceRoot, 'python');
    console.log('Whisper Service: Building Python wheel for CTranslate2 (no isolation, modern packaging)');

    // 1) Ensure modern toolchain in the outer env (user site)
    await this._runCommand(
      PYTHON_BIN,
      [
        '-m',
        'pip',
        'install',
        '--upgrade',
        'pip',
        'setuptools>=70',
        'wheel>=0.44',
        'build>=1.2',
        // CTranslate2 v4.7.1 pyproject.toml pins this exact build dependency.
        'pybind11==2.11.1',
        'packaging>=24.1', // <-- fixes canonicalize_version strip_trailing_zero
      ],
      { cwd: pythonDir, env: buildEnv }
    );

    // 2) Front-load the user site on PYTHONPATH so imports pick the upgraded packages over /usr/lib/python3/dist-packages
    let userSite = '';
    try {
      const res = await this._runCommand(
        PYTHON_BIN,
        ['-c', 'import site,sys; print(site.getusersitepackages())'],
        { env: buildEnv }
      );
      userSite = (res.stdout || '').trim();
    } catch {
      /* best effort */
    }

    const wheelEnv = { ...buildEnv };
    if (userSite) {
      wheelEnv.PYTHONPATH = userSite + (buildEnv.PYTHONPATH ? ':' + buildEnv.PYTHONPATH : '');
    }
    // Ensure headers/libs from installPrefix are visible
    wheelEnv.CTRANSLATE2_ROOT = installPrefix;
    wheelEnv.CMAKE_PREFIX_PATH = [installPrefix, wheelEnv.CMAKE_PREFIX_PATH || ''].filter(Boolean).join(':');
    wheelEnv.CPATH = [path.join(installPrefix, 'include'), wheelEnv.CPATH || ''].filter(Boolean).join(':');
    wheelEnv.CPLUS_INCLUDE_PATH = wheelEnv.CPATH;
    wheelEnv.LIBRARY_PATH = [path.join(installPrefix, 'lib'), wheelEnv.LIBRARY_PATH || ''].filter(Boolean).join(':');
    wheelEnv.LD_LIBRARY_PATH = [path.join(installPrefix, 'lib'), wheelEnv.LD_LIBRARY_PATH || ''].filter(Boolean).join(':');

    // 3) Build a wheel WITHOUT build isolation (so it uses the upgraded packages)
    await this._runCommand(
      PYTHON_BIN,
      ['-m', 'build', '--wheel', '--no-isolation'],
      {
        cwd: pythonDir,
        env: wheelEnv,
        streamOutput: true,
        streamPrefix: 'Whisper Service [ct2/wheel]'
      }
    );

    const distDir = path.join(pythonDir, 'dist');
    const files = await fs.promises.readdir(distDir);
    const wheelFile = files.find((f) => /^ctranslate2-.*\.whl$/.test(f));
    if (!wheelFile) {
      throw new Error('CTranslate2 wheel build completed but no ctranslate2-*.whl found in dist/');
    }
    const wheelPath = path.join(distDir, wheelFile);
    console.log(`Whisper Service: Installing Python wheel ${wheelPath}`);
    await this._runCommand(
      PYTHON_BIN,
      ['-m', 'pip', 'install', '--force-reinstall', '--no-deps', wheelPath],
      { cwd: pythonDir, env: wheelEnv }
    );

    // Make sure the linker sees /usr/local/lib (where libctranslate2.so installs)
    try {
      await this._runCommand('bash', ['-lc', `echo '/usr/local/lib' | sudo tee /etc/ld.so.conf.d/ctranslate2.conf >/dev/null && sudo ldconfig`], { env: buildEnv });
    } catch {
      // non-fatal if we lack sudo; child processes inherit LD_LIBRARY_PATH anyway
    }
  }

  async installDependencies() {
    const config = await this._getConfig();
    config.serviceStatus = 'installing';
    config.lastError = null;
    await config.save();

    const cwd = process.cwd();
    const hasCuda = this._hasCudaSupport();
    const enforceGpuOnly = hasCuda && this._isGpuOnlyRequested();
    const requestedWithCudnn = this._requestedWithCudnn();
    let attemptedCudaInstall = false;
    let cudaInstallSucceeded = false;
    let cudaReady = false;
    let cpuFallbackInstalled = false;
    let finalInstalled = false;
    const installFailures = [];

    const maxLogLength = 2000;
    const trimOutput = (text) => text.length > maxLogLength ? `${text.slice(0, maxLogLength)}...` : text;
    const recordInstallFailure = (message, error = null) => {
      const detail = String(message || '').trim();
      if (detail) {
        installFailures.push(detail);
      }
      if (error?.stdout?.trim()) {
        console.error(`Whisper Service: install failure stdout:\n${trimOutput(error.stdout.trim())}`);
      }
      if (error?.stderr?.trim()) {
        console.error(`Whisper Service: install failure stderr:\n${trimOutput(error.stderr.trim())}`);
      }
    };

    try {
      const runPip = async (label, args, options = {}) => {
        console.log(`Whisper Service: ${label} -> pip ${args.join(' ')}`);
        const result = await this._runCommand(PYTHON_BIN, ['-m', 'pip', ...args], { cwd, env: this._augmentedEnv(), ...options });
        if (result?.stdout?.trim()) console.log(`Whisper Service: ${label} output:\n${trimOutput(result.stdout.trim())}`);
        if (result?.stderr?.trim()) console.warn(`Whisper Service: ${label} warnings:\n${trimOutput(result.stderr.trim())}`);
        return result;
      };

      const pipInstall   = async (label, packages, options = {}) => { await runPip(label, ['install', ...packages], options); };
      const pipUninstall = async (label, packages) => {
        try { await runPip(label, ['uninstall', '-y', ...packages]); }
        catch (error) { console.warn(`Whisper Service: ${label} warning: ${error.message}`); }
      };

      await pipInstall('Upgrade pip', ['--upgrade', 'pip']);
      await pipInstall('Upgrade setuptools/wheel/numpy', ['--upgrade', 'setuptools', 'wheel', 'numpy']);
      await pipInstall('Upgrade huggingface hub toolchain', ['--upgrade', 'huggingface-hub', 'tokenizers', 'tqdm']);
      await pipInstall('Install faster-whisper', ['--upgrade', 'faster-whisper']);

      if (hasCuda) {
        attemptedCudaInstall = true;
        if (this._isJetson()) {
          console.log(
            `Whisper Service: Detected Jetson platform, building CTranslate2 from source with CUDA (cuDNN ${requestedWithCudnn ? 'enabled' : 'disabled'}).`
          );
          try {
            await pipUninstall('Remove existing ctranslate2', ['ctranslate2']);
            await this._buildCTranslate2FromSource({ withCudnn: requestedWithCudnn });
            cudaInstallSucceeded = true;
          } catch (error) {
            console.error('Whisper Service: Failed to build CTranslate2 with CUDA support:', error.message);
            recordInstallFailure(`CUDA source build failed: ${error.message}`, error);
          }
        } else {
          try {
            await pipUninstall('Remove existing ctranslate2', ['ctranslate2']);
            await pipInstall('Install CUDA-enabled ctranslate2 wheel', ['--only-binary=:all:', '--no-cache-dir', 'ctranslate2>=4.4,<5']);
            cudaInstallSucceeded = true;
          } catch (error) {
            console.warn(`Whisper Service: CUDA-enabled CTranslate2 wheel install failed (${error.message})`);
            recordInstallFailure(`CUDA wheel install failed: ${error.message}`, error);
          }
        }
      }

      if (!cudaInstallSucceeded) {
        if (enforceGpuOnly) {
          const reason = 'GPU-only mode is enabled; skipping CPU ctranslate2 fallback install.';
          console.warn(`Whisper Service: ${reason}`);
          recordInstallFailure(reason);
        } else {
          try {
            await pipInstall('Install CPU ctranslate2 wheel', ['--only-binary=:all:', '--no-cache-dir', 'ctranslate2>=4.4,<5']);
            cpuFallbackInstalled = true;
          } catch (error) {
            console.warn(`Whisper Service: CPU CTranslate2 wheel install failed (${error.message})`);
            recordInstallFailure(`CPU ctranslate2 install failed: ${error.message}`, error);
          }
        }
      }

      await pipInstall('Install soundfile', ['--upgrade', 'soundfile']);

      if (cudaInstallSucceeded) {
        cudaReady = await this._verifyCudaRuntime();
        if (!cudaReady) {
          const reason = enforceGpuOnly
            ? 'CUDA installed but runtime verification failed (GPU-only mode).'
            : 'CUDA installed but runtime not ready; using CPU.';
          console.warn(`Whisper Service: ${reason}`);
          recordInstallFailure(reason);
        }
      }

      finalInstalled = await this._detectDependencies();
      config.serviceStatus = finalInstalled ? 'stopped' : 'error';
      config.buildWithCudnn = (hasCuda && cudaInstallSucceeded) ? requestedWithCudnn : null;
      if (!finalInstalled) {
        const failureSummary = installFailures.length > 0
          ? installFailures.join(' | ')
          : 'Whisper dependencies failed to install. Check server logs for details.';
        this.lastAutoInstallFailureAt = Date.now();
        this.lastAutoInstallFailureMessage = failureSummary;
        config.lastError = {
          message: failureSummary,
          timestamp: new Date()
        };
      } else {
        this.lastAutoInstallFailureAt = 0;
        this.lastAutoInstallFailureMessage = null;
        config.lastError = null;
      }
      await config.save();
    } catch (error) {
      this.lastAutoInstallFailureAt = Date.now();
      this.lastAutoInstallFailureMessage = error.message || 'Failed to install Whisper dependencies';
      config.serviceStatus = 'error';
      config.servicePid = null;
      config.serviceOwner = null;
      config.activeDevice = null;
      config.activeComputeType = null;
      config.buildWithCudnn = null;
      config.lastError = {
        message: error.message || 'Failed to install Whisper dependencies',
        timestamp: new Date()
      };
      await config.save();
      throw error;
    }

    const suffix = attemptedCudaInstall
      ? (cudaInstallSucceeded ? (cudaReady ? ` (CUDA ready, cuDNN ${requestedWithCudnn ? 'enabled' : 'disabled'})` : ' (CUDA installed but runtime not ready, CPU fallback)') : (cpuFallbackInstalled ? ' (CUDA install failed, CPU fallback)' : ' (CUDA install failed)'))
      : '';

    return { success: finalInstalled, message: `faster-whisper installed ${finalInstalled ? 'successfully' : 'with issues'}${suffix}` };
  }

  async checkDeferredDependencies() {
    if (this.dependencyCheckDeferred && !this.dependencyCheckPromise) {
      this.dependencyCheckPromise = this._detectDependencies().then(() => {
        this.dependencyCheckDeferred = false;
      }).finally(() => { this.dependencyCheckPromise = null; });
    }
    await this.dependencyCheckPromise;
  }

  async _ensureInstalled() {
    await this.checkDeferredDependencies();
    let config = await this._getConfig();
    const requiresCudaBuildSync = this._isJetson() && this._hasCudaSupport();
    const requestedWithCudnn = this._requestedWithCudnn();
    const buildMismatch = requiresCudaBuildSync && typeof config.buildWithCudnn === 'boolean'
      && config.buildWithCudnn !== requestedWithCudnn;

    if (buildMismatch) {
      const mismatchMessage = `Whisper Service: build mismatch detected (installed cuDNN ${config.buildWithCudnn ? 'enabled' : 'disabled'}, requested ${requestedWithCudnn ? 'enabled' : 'disabled'}).`;
      if (this._isTruthyFlag(process.env.WHISPER_AUTO_REPAIR_BUILD ?? '1')) {
        console.warn(`${mismatchMessage} Rebuilding dependencies to match requested configuration.`);
        await this.installDependencies();
        config = await this._getConfig();
      } else {
        throw new Error(`${mismatchMessage} Re-run Whisper dependency install.`);
      }
    }

    if (!config.isInstalled) {
      const detected = await this._detectDependencies();
      if (!detected) {
        if (!this._isTruthyFlag(process.env.WHISPER_AUTO_INSTALL_ON_DEMAND ?? '1')) {
          throw new Error('Whisper dependencies are not installed yet');
        }

        if (!this.initializing && this.lastAutoInstallFailureAt > 0) {
          const cooldownMs = this._getAutoInstallRetryCooldownMs();
          const elapsedMs = Date.now() - this.lastAutoInstallFailureAt;
          if (elapsedMs >= 0 && elapsedMs < cooldownMs) {
            const retryInSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
            throw new Error(
              `${this._getRecentAutoInstallFailureMessage()} (automatic retry cooldown active, retry in ${retryInSeconds}s)`
            );
          }
        }

        if (!this.initializing) {
          console.warn('Whisper Service: dependencies missing; running installDependencies() automatically.');
          this.initializing = this.installDependencies();
        }

        try {
          await this.initializing;
        } catch (error) {
          this.lastAutoInstallFailureAt = Date.now();
          this.lastAutoInstallFailureMessage = error.message || this._getRecentAutoInstallFailureMessage();
          throw error;
        } finally {
          this.initializing = null;
        }

        const detectedAfterInstall = await this._detectDependencies();
        if (!detectedAfterInstall) {
          config = await this._getConfig();
          const reason = config?.lastError?.message || this._getRecentAutoInstallFailureMessage();
          this.lastAutoInstallFailureAt = Date.now();
          this.lastAutoInstallFailureMessage = reason;
          throw new Error(reason);
        }

        this.lastAutoInstallFailureAt = 0;
        this.lastAutoInstallFailureMessage = null;
      }
    }
  }

  async startService(modelName, options = {}) {
    await this._ensureInstalled();
    const config = await this._getConfig();

    const targetModel = modelName || config.activeModel || 'small';
    config.serviceStatus = 'starting';
    await config.save();

    if (this.runtime) { await this.runtime.stop(); this.runtime = null; }

    const devicePreference = options.devicePreference || process.env.WHISPER_DEVICE || 'auto';
    const computePreference = options.computePreference || process.env.WHISPER_COMPUTE_TYPE || 'auto';
    const deviceCandidates  = this._resolveDeviceCandidates(devicePreference);
    let startError = null;

    for (const device of deviceCandidates) {
      const computeCandidates = this._resolveComputeCandidates(computePreference, device);
      for (const computeType of computeCandidates) {
        const runtime = this._createRuntime({
          modelName: targetModel,
          modelDir: config.modelDirectory || DEFAULT_MODEL_DIR,
          device,
          computeType
        });

        try {
          await runtime.start(true);
          const runtimeStatus = await runtime.waitUntilReady(options.startupTimeoutMs || STARTUP_READY_TIMEOUT_MS);
          if (!runtimeStatus.running) throw new Error('Whisper runtime exited before reporting ready');

          const resolvedDevice  = runtimeStatus.device || device;
          const resolvedCompute = runtimeStatus.computeType || computeType;

          this.runtime = runtime;
          config.serviceStatus = 'running';
          config.servicePid = runtime.child?.pid || null;
          config.serviceOwner = os.userInfo().username;
          config.activeModel = targetModel;
          config.activeDevice = resolvedDevice;
          config.activeComputeType = resolvedCompute;
          config.lastError = null;
          await config.save();
          console.log(`Whisper Service: started runtime device=${resolvedDevice} computeType=${resolvedCompute} model=${targetModel}`);

          return {
            success: true,
            message: `Whisper service started (${resolvedDevice}, ${resolvedCompute})`,
            pid: config.servicePid,
            device: resolvedDevice,
            computeType: resolvedCompute
          };
        } catch (error) {
          startError = error;
          console.warn('%s', `Whisper Service: failed to start with device=${device} computeType=${computeType}:`, error.message);
          const startupLogs = runtime?.logBuffer?.slice(-40).join('\n');
          if (startupLogs && startupLogs.trim()) {
            console.warn(
              `Whisper Service: startup logs for device=${device} computeType=${computeType}:\n${startupLogs}`
            );
          }
          try { await runtime.stop('SIGKILL'); } catch (stopError) { console.warn('Whisper Service: error while stopping failed runtime:', stopError.message); }
          this.runtime = null;
        }
      }
    }

    config.serviceStatus = 'error';
    config.servicePid = null;
    config.serviceOwner = null;
    config.activeDevice = null;
    config.activeComputeType = null;
    await config.setError(startError?.message || 'Failed to start Whisper service');
    await config.save();
    throw startError || new Error('Failed to start Whisper service');
  }

  _createRuntime(options) {
    return new WhisperRuntime(options);
  }

  async _ensureRuntimeReady(config) {
    if (this.runtime) {
      const runtimeStatus = await this.runtime.status().catch(() => ({ running: false }));
      if (runtimeStatus.running) {
        return config;
      }

      this.runtime = null;
      config.serviceStatus = 'stopped';
      config.servicePid = null;
      config.serviceOwner = null;
      config.activeDevice = null;
      config.activeComputeType = null;
      await config.save();
    }

    if (!config.autoStart) {
      throw new Error('Whisper service is not running');
    }

    await this.startService(config.activeModel);
    return this._getConfig();
  }

  async stopService() {
    const config = await this._getConfig();
    if (this.runtime) { await this.runtime.stop(); this.runtime = null; }
    config.serviceStatus = 'stopped';
    config.servicePid = null;
    config.serviceOwner = null;
    config.activeDevice = null;
    config.activeComputeType = null;
    await config.save();
    return { success: true, message: 'Whisper service stopped' };
  }

  async restartService(modelName, options = {}) {
    await this.stopService();
    return this.startService(modelName, options);
  }

  async getStatus() {
    await this.checkDeferredDependencies();
    const config = await this._getConfig();
    const runtimeStatus = await (this.runtime ? this.runtime.status() : { running: false });
    return {
      isInstalled: config.isInstalled,
      serviceStatus: config.serviceStatus,
      serviceRunning: Boolean(runtimeStatus.running),
      servicePid: config.servicePid,
      serviceOwner: config.serviceOwner,
      activeModel: config.activeModel,
      activeDevice: config.activeDevice || runtimeStatus.device || null,
      activeComputeType: config.activeComputeType || runtimeStatus.computeType || null,
      buildWithCudnn: typeof config.buildWithCudnn === 'boolean' ? config.buildWithCudnn : null,
      installedModels: config.installedModels,
      availableModels: AVAILABLE_MODELS,
      modelDirectory: config.modelDirectory,
      lastError: config.lastError,
      logs: this.runtime?.logBuffer?.slice(-100) || []
    };
  }

  async listInstalledModels() {
    const config = await this._getConfig();
    return config.installedModels;
  }

  async listAvailableModels() {
    return AVAILABLE_MODELS;
  }

  async downloadModel(modelName) {
    await this._ensureInstalled();
    const config = await this._getConfig();
    const target = AVAILABLE_MODELS.find((m) => m.name === modelName);
    if (!target) throw new Error(`Model "${modelName}" is not supported`);

    const args = [DOWNLOAD_SCRIPT, '--model', modelName, '--output-dir', config.modelDirectory];
    await this._runCommand(PYTHON_BIN, args, { cwd: process.cwd(), env: this._augmentedEnv() });

    const modelPath = path.join(config.modelDirectory, modelName);
    const sizeBytes = await this._calculateDirectorySize(modelPath);

    await config.upsertModel({
      name: modelName,
      variant: target.languages.includes('en') && target.languages.length === 1 ? 'english' : 'multilingual',
      sizeBytes,
      computeType: process.env.WHISPER_COMPUTE_TYPE || 'float16',
      languages: target.languages,
      path: modelPath,
      downloadedAt: new Date()
    });

    return { success: true, message: `Model "${modelName}" downloaded` };
  }

  async setActiveModel(modelName) {
    await this._ensureInstalled();
    const config = await this._getConfig();
    const modelExists = config.installedModels.some((m) => m.name === modelName);
    if (!modelExists) throw new Error(`Model "${modelName}" has not been downloaded`);

    config.activeModel = modelName;
    await config.save();

    if (this.runtime) await this.restartService(modelName);

    return { success: true, message: `Active Whisper model set to ${modelName}` };
  }

  async transcribe({ audioBuffer, sampleRate = 16000, channels = 1, language = 'en', beamSize = null }) {
    await this._ensureInstalled();
    let config = await this._getConfig();
    config = await this._ensureRuntimeReady(config);
    const wavBuffer = pcmToWav(audioBuffer, sampleRate, channels);
    const tmpDir = ensureDirectory(path.join(os.tmpdir(), 'homebrain-whisper'));
    const filename = `${Date.now()}-${crypto.randomUUID()}.wav`;
    const filePath = path.join(tmpDir, filename);
    await fs.promises.writeFile(filePath, wavBuffer);

    const transcribeOnce = async () => this._transcribeRuntimeFile({
      filePath,
      language,
      config,
      vadFilter: true,
      beamSize
    });

    try {
      return await transcribeOnce();
    } catch (error) {
      return this._handleCudaTranscriptionFailure({ error, config, transcribeOnce });
    } finally {
      fs.promises.unlink(filePath).catch(() => {});
    }
  }

  async transcribeFile({ filePath, language = 'en', vadFilter = true, beamSize = null }) {
    await this._ensureInstalled();
    let config = await this._getConfig();
    config = await this._ensureRuntimeReady(config);

    const resolvedPath = path.resolve(String(filePath || ''));
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      throw new Error(`Audio file not found: ${resolvedPath || '(empty path)'}`);
    }

    const transcribeOnce = async () => this._transcribeRuntimeFile({
      filePath: resolvedPath,
      language,
      config,
      vadFilter,
      beamSize
    });

    try {
      return await transcribeOnce();
    } catch (error) {
      return this._handleCudaTranscriptionFailure({ error, config, transcribeOnce });
    }
  }

  async _transcribeRuntimeFile({ filePath, language, config, vadFilter = true, beamSize = null }) {
    const started = Date.now();
    const result = await this.runtime.transcribe({
      file: filePath,
      language: language === 'auto' ? null : language,
      vadFilter,
      beamSize
    });
    const duration = Date.now() - started;
    return {
      text: (result.text || '').trim(),
      segments: Array.isArray(result.segments) ? result.segments : [],
      language: result?.info?.language || language,
      avgLogProb: result?.info?.avg_logprob ?? null,
      provider: 'whisper_local',
      model: config.activeModel,
      device: this.runtime?.device || config.activeDevice || null,
      computeType: this.runtime?.computeType || config.activeComputeType || null,
      processingTimeMs: duration
    };
  }

  async _runCommand(command, args, options = {}) {
    const executable = normalizeExecutable(command);
    const normalizedArgs = normalizeCommandArguments(args);
    const {
      streamOutput = false,
      streamPrefix = '',
      maxOutputBytes = COMMAND_OUTPUT_LIMIT_BYTES,
      ...spawnOptions
    } = options;
    const emitLine = (line, isError = false) => {
      const text = String(line || '').trim();
      if (!text) return;
      const prefix = streamPrefix ? `${streamPrefix} ` : '';
      if (isError) console.warn(`${prefix}${text}`);
      else console.log(`${prefix}${text}`);
    };

    const emitChunk = (chunk, isError = false) => {
      const text = chunk.toString();
      text.split(/\r?\n/).forEach((line) => emitLine(line, isError));
    };

    return new Promise((resolve, reject) => {
      // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process -- executable and argv are normalized above; shell execution is explicitly disabled.
      const child = spawn(executable, normalizedArgs, {
        ...spawnOptions,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      const stdout = createBoundedTextBuffer(maxOutputBytes);
      const stderr = createBoundedTextBuffer(maxOutputBytes);
      child.stdout.on('data', (d) => {
        stdout.append(d);
        if (streamOutput) emitChunk(d, false);
      });
      child.stderr.on('data', (d) => {
        stderr.append(d);
        if (streamOutput) emitChunk(d, true);
      });
      child.on('error', (error) => reject(formatSpawnError(executable, normalizedArgs, error)));
      child.on('close', (code) => {
        const stdoutText = stdout.value();
        const stderrText = stderr.value();

        if (code === 0) resolve({ stdout: stdoutText, stderr: stderrText });
        else {
          const error = new Error(`${executable} ${normalizedArgs.join(' ')} exited with code ${code}\n${stderrText}`);
          error.stdout = stdoutText;
          error.stderr = stderrText;
          reject(error);
        }
      });
    });
  }

  async _calculateDirectorySize(dirPath) {
    try {
      const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
      let totalSize = 0;
      for (const entry of entries) {
        const entryPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) totalSize += await this._calculateDirectorySize(entryPath);
        else if (entry.isFile())  totalSize += (await fs.promises.stat(entryPath)).size;
      }
      return totalSize;
    } catch {
      return 0;
    }
  }

  _getRecentRuntimeLogs(limit = 20) {
    if (!this.runtime?.logBuffer?.length) {
      return '';
    }
    return this.runtime.logBuffer.slice(-limit).join('\n');
  }

  _normalizeComputeType(value) {
    if (typeof value !== 'string') {
      return '';
    }
    return value.trim().toLowerCase();
  }

  _getGpuRecoveryComputeCandidates(currentComputeType = null) {
    const envValue = process.env.WHISPER_GPU_RECOVERY_COMPUTE_TYPES;
    const requested = (typeof envValue === 'string' && envValue.trim().length > 0)
      ? envValue.split(',').map((entry) => this._normalizeComputeType(entry))
      : ['int8_float16', 'float16', 'float32'];
    const current = this._normalizeComputeType(currentComputeType);
    const unique = [];
    for (const candidate of requested) {
      if (!candidate || candidate === current || unique.includes(candidate)) {
        continue;
      }
      unique.push(candidate);
    }
    return unique;
  }

  _isCpuFallbackAllowed() {
    if (process.env.WHISPER_GPU_ONLY === '1') {
      return false;
    }
    if (process.env.WHISPER_ALLOW_CPU_FALLBACK === '0') {
      return false;
    }
    return true;
  }

  _logCudaFailure(error, recentLogs = '') {
    console.warn(`Whisper Service: CUDA transcription error: ${error?.message || 'Unknown error'}`);
    if (recentLogs && recentLogs.trim()) {
      console.warn(`Whisper Service: CUDA runtime recent logs:\n${recentLogs}`);
    }
  }

  _isCudnnExecutionFailure(error, logs = '') {
    const combined = `${error?.message || ''}\n${logs || ''}`.toLowerCase();
    return combined.includes('cudnn_status_execution_failed')
      || combined.includes('cudnn_status_not_supported')
      || combined.includes('cudnn failed');
  }

  async _startNoCudnnRepair(config) {
    if (this.noCudnnRepairPromise) {
      return this.noCudnnRepairPromise;
    }

    this.noCudnnRepairPromise = (async () => {
      process.env.WHISPER_CT2_WITH_CUDNN = '0';
      console.warn('Whisper Service: starting automatic Jetson repair (rebuild CTranslate2 with cuDNN disabled for CUDA path).');

      const installResult = await this.installDependencies();
      if (!installResult?.success) {
        throw new Error(installResult?.message || 'No-cuDNN rebuild failed');
      }

      const preferredCompute = process.env.WHISPER_COMPUTE_TYPE || 'int8_float16';
      await this.restartService(config.activeModel, {
        devicePreference: 'cuda',
        computePreference: preferredCompute
      });
      console.warn(`Whisper Service: automatic Jetson repair completed; CUDA runtime restarted (computeType=${preferredCompute}).`);
      return true;
    })();

    try {
      return await this.noCudnnRepairPromise;
    } finally {
      this.noCudnnRepairPromise = null;
    }
  }

  async _tryNoCudnnJetsonRepair({ error, recentLogs, config, transcribeOnce }) {
    if (!this._shouldAutoDisableCudnnOnFailure()) {
      return null;
    }
    if (!this._isCudnnExecutionFailure(error, recentLogs)) {
      return null;
    }
    const now = Date.now();
    const cooldownMs = Number.parseInt(String(process.env.WHISPER_NO_CUDNN_REPAIR_COOLDOWN_MS || '600000'), 10);
    if (!this.noCudnnRepairPromise
      && Number.isFinite(cooldownMs)
      && cooldownMs > 0
      && (now - (this.noCudnnRepairAttemptedAt || 0)) < cooldownMs) {
      return null;
    }

    this.noCudnnRepairAttemptedAt = now;
    try {
      await this._startNoCudnnRepair(config);
      const retry = await transcribeOnce();
      retry.fallback = {
        from: 'cuda',
        to: 'cuda',
        reason: 'auto_rebuild_without_cudnn'
      };
      return retry;
    } catch (repairError) {
      console.warn(`Whisper Service: automatic Jetson no-cuDNN repair failed: ${repairError.message}`);
      return null;
    }
  }

  async _tryCudaRecovery({ config, transcribeOnce, currentComputeType = null }) {
    if (process.env.WHISPER_CUDA_RECOVERY === '0') {
      return null;
    }

    const recoveryCandidates = this._getGpuRecoveryComputeCandidates(currentComputeType);
    for (const computeType of recoveryCandidates) {
      try {
        console.warn(`Whisper Service: attempting CUDA recovery with computeType=${computeType}.`);
        await this.restartService(config.activeModel, {
          devicePreference: 'cuda',
          computePreference: computeType
        });
        const retry = await transcribeOnce();
        retry.fallback = {
          from: 'cuda',
          to: 'cuda',
          reason: 'cudnn_execution_failed',
          computeType
        };
        console.warn(`Whisper Service: CUDA recovery succeeded with computeType=${computeType}.`);
        return retry;
      } catch (recoveryError) {
        console.warn(`Whisper Service: CUDA recovery failed with computeType=${computeType}: ${recoveryError.message}`);
      }
    }

    return null;
  }

  async _handleCudaTranscriptionFailure({ error, config, transcribeOnce }) {
    const recentLogs = this._getRecentRuntimeLogs(40);
    const isCudaFailure = this.runtime?.device === 'cuda' && this._isCudaExecutionFailure(error, recentLogs);
    if (!isCudaFailure) {
      throw error;
    }

    const currentComputeType = this.runtime?.computeType || config.activeComputeType || null;
    this._logCudaFailure(error, recentLogs);

    const repaired = await this._tryNoCudnnJetsonRepair({
      error,
      recentLogs,
      config,
      transcribeOnce
    });
    if (repaired) {
      return repaired;
    }

    const recovered = await this._tryCudaRecovery({
      config,
      transcribeOnce,
      currentComputeType
    });
    if (recovered) {
      return recovered;
    }

    if (!this._isCpuFallbackAllowed()) {
      throw new Error(`Whisper CUDA execution failed (computeType=${currentComputeType || 'unknown'}) and CPU fallback is disabled.`);
    }

    console.warn('Whisper Service: CUDA transcription failed; restarting on CPU float32.');
    try {
      await this.restartService(config.activeModel, {
        devicePreference: 'cpu',
        computePreference: 'float32'
      });
    } catch (restartError) {
      const message = `Whisper CUDA execution failed and CPU fallback could not start: ${restartError.message}`;
      throw new Error(message);
    }

    const retry = await transcribeOnce();
    retry.fallback = {
      from: 'cuda',
      to: 'cpu',
      reason: 'cudnn_execution_failed',
      computeType: currentComputeType || undefined
    };
    return retry;
  }

  _isCudaExecutionFailure(error, logs = '') {
    const combined = `${error?.message || ''}\n${logs || ''}`.toLowerCase();
    return combined.includes('cudnn_status_execution_failed')
      || combined.includes('cudnn_status_not_supported')
      || combined.includes('cudnn failed')
      || combined.includes('cublas')
      || combined.includes('cuda error')
      || combined.includes('cuda failed')
      || combined.includes('out of memory');
  }
}

module.exports = new WhisperService();
