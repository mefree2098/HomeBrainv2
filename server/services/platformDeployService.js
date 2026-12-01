const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const os = require('node:os');
const { finished } = require('node:stream/promises');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const wakeWordTrainingService = require('./wakeWordTrainingService');
const eventStreamService = require('./eventStreamService');
const caddyAdminService = require('./caddyAdminService');
const reverseProxyService = require('./reverseProxyService');
const oidcService = require('./oidcService');
const adminBootstrapService = require('./adminBootstrapService');
const alexaBrokerService = require('./alexaBrokerService');
const mqttPlatformService = require('./mqttPlatformService');
const platformManagedService = require('./platformManagedService');
const { isHardenedService, hostControlInvocation, requestHostControl } = require('../utils/hostControl');

const MAX_LOG_TAIL_BYTES = 64 * 1024;
const MAX_CAPTURED_COMMAND_OUTPUT_BYTES = 4 * 1024 * 1024;
const DEFAULT_COMMAND_TIMEOUT_MS = 15 * 60_000;
const DEFAULT_LOGGED_COMMAND_TIMEOUT_MS = 4 * 60 * 60_000;
const DEPLOY_JOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const INTERRUPTED_JOB_RECONCILE_GRACE_MS = Math.max(
  30 * 1000,
  Number(process.env.HOMEBRAIN_DEPLOY_INTERRUPTED_JOB_GRACE_MS || 5 * 60 * 1000)
);
const DEPENDENCY_ARTIFACT_PATHS = Object.freeze([
  'node_modules',
  path.join('client', 'node_modules'),
  path.join('server', 'node_modules'),
  path.join('broker', 'node_modules'),
  path.join('lambda', 'node_modules')
]);
const WAKEWORD_REQUIRED_PYTHON_MODULES = Object.freeze([
  'openwakeword',
  'onnxscript',
  'pathvalidate',
  'piper'
]);
const DEFAULT_CORE_RESTART_COMMAND = 'sudo -n systemctl daemon-reload || true; sudo -n systemctl start --no-block homebrain-restart-helper';

const DEPLOY_PRESETS = Object.freeze({
  safe: Object.freeze({
    id: 'safe',
    label: 'Safe',
    description: 'Install dependencies, build, run server tests, then restart services.',
    defaults: Object.freeze({
      allowDirty: false,
      installDependencies: true,
      runServerTests: true,
      runClientLint: false,
      restartServices: true
    })
  }),
  minimal: Object.freeze({
    id: 'minimal',
    label: 'Minimal',
    description: 'Fastest path: pull/build/restart only. Skips dependency installs and tests.',
    defaults: Object.freeze({
      allowDirty: false,
      installDependencies: false,
      runServerTests: false,
      runClientLint: false,
      restartServices: true
    })
  }),
  full: Object.freeze({
    id: 'full',
    label: 'Full',
    description: 'Most thorough: install deps, lint client, run tests, then restart services.',
    defaults: Object.freeze({
      allowDirty: false,
      installDependencies: true,
      runServerTests: true,
      runClientLint: true,
      restartServices: true
    })
  })
});

const DB_READY_STATE = Object.freeze({
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
});

function trimStdout(value) {
  return (value || '').toString().trim();
}

function parseTimestampMs(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeDeployJobId(value) {
  const jobId = typeof value === 'string' ? value.trim() : '';
  if (!DEPLOY_JOB_ID_PATTERN.test(jobId) || jobId.includes('..')) {
    const error = new Error('Deployment job id is invalid');
    error.code = 'INVALID_JOB_ID';
    throw error;
  }
  return jobId;
}

function normalizeProcessInvocation(command, args = []) {
  const executable = typeof command === 'string' ? command.trim() : '';
  const safeBasename = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,127}$/.test(executable);
  const safeAbsolutePath = path.isAbsolute(executable)
    && executable.length <= 4096
    && !executable.includes('\0')
    && !executable.includes('\r')
    && !executable.includes('\n');
  if (!safeBasename && !safeAbsolutePath) {
    throw new Error('Invalid deployment command executable');
  }
  if (!Array.isArray(args) || args.length > 512) {
    throw new Error('Invalid deployment command argument list');
  }
  return {
    command: executable,
    args: args.map((arg) => {
      if (typeof arg !== 'string' || arg.length > 65_536 || arg.includes('\0')) {
        throw new Error('Invalid deployment command argument');
      }
      return arg;
    })
  };
}

function appendBoundedOutput(current, chunk, maxBytes = MAX_CAPTURED_COMMAND_OUTPUT_BYTES) {
  const value = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
  if (!value || Buffer.byteLength(current, 'utf8') >= maxBytes) {
    return current;
  }
  const remaining = maxBytes - Buffer.byteLength(current, 'utf8');
  return current + Buffer.from(value).subarray(0, remaining).toString('utf8');
}

function normalizeCommandTimeout(value, fallback) {
  const parsed = Number(value);
  return Math.min(8 * 60 * 60_000, Math.max(1000, Number.isFinite(parsed) ? parsed : fallback));
}

class PlatformDeployService {
  constructor(options = {}) {
    this.projectRoot = options.projectRoot || path.resolve(__dirname, '..', '..');
    this.dataDir = options.dataDir || path.join(__dirname, '..', 'data', 'platform-deploy');
    this.jobsDir = path.join(this.dataDir, 'jobs');
    this.latestJobRefPath = path.join(this.dataDir, 'latest-job.txt');
    this.pendingRestartPath = path.join(this.dataDir, 'pending-restart.json');
    this.initialized = false;
    this.startDeployInProgress = false;
    this.spawnProcess = options.spawnProcess || spawn;
    // Cleaning client/dist can roll back freshly built frontend bundles on systems
    // that serve dist directly. Keep this opt-in only.
    this.autoCleanClientDist = process.env.HOMEBRAIN_DEPLOY_AUTOCLEAN_CLIENT_DIST === 'true';
    this.autoRecoverDirtyRepo = process.env.HOMEBRAIN_DEPLOY_AUTO_STASH_DIRTY !== 'false';
    // HomeBrain's Ollama page owns the runtime handoff. Restarting the host
    // ollama.service during deploy resurrects an external manager.
    this.restartOllamaOnDeploy = process.env.HOMEBRAIN_DEPLOY_RESTART_OLLAMA === 'true';
    this.defaultOllamaRestartCommand = process.env.HOMEBRAIN_DEPLOY_OLLAMA_RESTART_CMD || '';
    this.customRestartCommand = process.env.HOMEBRAIN_DEPLOY_RESTART_CMD || '';
    this.coreRestartCommand = process.env.HOMEBRAIN_DEPLOY_CORE_RESTART_CMD
      || DEFAULT_CORE_RESTART_COMMAND;
    this.legacyDiscoveryServiceName = process.env.HOMEBRAIN_LEGACY_DISCOVERY_SERVICE_NAME || 'homebrain-discovery';
    this.alexaBrokerService = options.alexaBrokerService || alexaBrokerService;
    this.mqttPlatformService = options.mqttPlatformService || mqttPlatformService;
    this.directRadioService = options.directRadioService || require('./directRadioService');
    this.runtimeSnapshotCaptured = false;
    this.runtimeSnapshot = {
      pid: typeof options.runtimePid === 'number' ? options.runtimePid : process.pid,
      bootedAt: typeof options.runtimeStartedAt === 'string' && options.runtimeStartedAt
        ? options.runtimeStartedAt
        : new Date().toISOString(),
      loadedBranch: null,
      loadedCommit: null,
      loadedShortCommit: null
    };
  }

  async initialize() {
    if (this.initialized) {
      return;
    }

    await fsp.mkdir(this.jobsDir, { recursive: true });
    this.initialized = true;
  }

  async ensureRuntimeSnapshot(force = false) {
    if (this.runtimeSnapshotCaptured && !force) {
      return this.runtimeSnapshot;
    }

    try {
      const repoStatus = await this.getRepoStatus();
      this.runtimeSnapshot = {
        ...this.runtimeSnapshot,
        loadedBranch: repoStatus.branch || null,
        loadedCommit: repoStatus.commit || null,
        loadedShortCommit: repoStatus.shortCommit || null
      };
      this.runtimeSnapshotCaptured = true;
    } catch (error) {
      this.runtimeSnapshotCaptured = false;
    }

    return this.runtimeSnapshot;
  }

  async getRuntimeInfo(repoStatus = null) {
    const snapshot = await this.ensureRuntimeSnapshot();
    const currentRepoStatus = repoStatus || await this.getRepoStatus().catch(() => null);
    const repoMatchesRuntime = currentRepoStatus?.commit && snapshot.loadedCommit
      ? currentRepoStatus.commit === snapshot.loadedCommit
      : null;

    return {
      ...snapshot,
      nodeVersion: process.versions.node,
      opensslVersion: process.versions.openssl,
      uptimeSeconds: Math.max(0, Math.floor(process.uptime())),
      repoMatchesRuntime
    };
  }

  getDeployPresets() {
    return Object.values(DEPLOY_PRESETS);
  }

  resolveDeployOptions(options = {}) {
    const presetId = typeof options.preset === 'string' && DEPLOY_PRESETS[options.preset]
      ? options.preset
      : 'safe';
    const preset = DEPLOY_PRESETS[presetId];
    const defaults = preset.defaults;
    const pickBoolean = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

    return {
      preset: presetId,
      allowDirty: pickBoolean(options.allowDirty, defaults.allowDirty),
      autoRecoverDirtyRepo: pickBoolean(options.autoRecoverDirtyRepo, this.autoRecoverDirtyRepo),
      installDependencies: pickBoolean(options.installDependencies, defaults.installDependencies),
      runServerTests: pickBoolean(options.runServerTests, defaults.runServerTests),
      runClientLint: pickBoolean(options.runClientLint, defaults.runClientLint),
      restartServices: pickBoolean(options.restartServices, defaults.restartServices)
    };
  }

  async getDeployHealth(app) {
    await this.finalizePendingRestart().catch(() => null);

    const checkedAt = new Date().toISOString();
    const repoStatus = await this.getRepoStatus().catch(() => null);
    const runtime = await this.getRuntimeInfo(repoStatus);
    const pendingRestart = await this.readPendingRestart();
    const api = {
      status: 'healthy',
      message: 'API process is responding.'
    };

    const voiceWs = app?.get?.('voiceWebSocket') || null;
    const wsServerInitialized = Boolean(voiceWs?.wss);
    const wsConnections = typeof voiceWs?.deviceConnections?.size === 'number'
      ? voiceWs.deviceConnections.size
      : 0;
    const websocket = {
      status: wsServerInitialized ? 'healthy' : 'degraded',
      message: wsServerInitialized
        ? 'Voice WebSocket server is initialized.'
        : 'Voice WebSocket server is not initialized.',
      serverInitialized: wsServerInitialized,
      connectedDevices: wsConnections
    };

    const dbReadyState = mongoose.connection.readyState;
    const database = {
      status: dbReadyState === 1 ? 'healthy' : 'degraded',
      message: `MongoDB is ${DB_READY_STATE[dbReadyState] || 'unknown'}.`,
      readyState: dbReadyState,
      state: DB_READY_STATE[dbReadyState] || 'unknown'
    };

    let wakeQueue = { active: [], pending: [] };
    try {
      wakeQueue = await wakeWordTrainingService.getQueueStatus();
    } catch (error) {
      wakeQueue = { active: [], pending: [] };
    }

    const pythonExecutable = wakeWordTrainingService.pythonExecutable || null;
    const workerBinaryAvailable = Boolean(pythonExecutable && fs.existsSync(pythonExecutable));
    const wakeWordWorker = {
      status: workerBinaryAvailable ? 'healthy' : 'degraded',
      message: workerBinaryAvailable
        ? 'Wake-word worker executable is available.'
        : 'Wake-word worker executable is missing.',
      pythonExecutable,
      activeJobs: wakeQueue.active.length,
      pendingJobs: wakeQueue.pending.length
    };

    const caddyStatus = await caddyAdminService.ping().catch((error) => ({
      reachable: false,
      error: error.message
    }));
    const reverseProxy = {
      status: caddyStatus.reachable ? 'healthy' : 'degraded',
      message: caddyStatus.reachable
        ? 'Caddy admin API is reachable.'
        : `Caddy admin API is unavailable${caddyStatus.error ? `: ${caddyStatus.error}` : '.'}`
    };

    const mqttStatus = await this.mqttPlatformService.getStatus({ probe: true }).catch((error) => ({
      status: 'degraded',
      message: `MQTT bridge status unavailable: ${error.message}`,
      enabled: false,
      mode: 'unknown',
      connected: false,
      reachable: false,
      brokerUrl: null,
      topicPrefix: null,
      lastError: error.message
    }));
    const mqttBroker = {
      status: mqttStatus.status,
      message: mqttStatus.message,
      enabled: mqttStatus.enabled,
      mode: mqttStatus.mode,
      brokerUrl: mqttStatus.brokerUrl,
      topicPrefix: mqttStatus.topicPrefix,
      connected: mqttStatus.connected,
      reachable: mqttStatus.reachable,
      lastConnectedAt: mqttStatus.lastConnectedAt || null,
      lastPublishedAt: mqttStatus.lastPublishedAt || null,
      lastError: mqttStatus.lastError || null
    };

    const runtimeMatchesRepo = runtime.repoMatchesRuntime === true;
    const deployment = {
      status: runtimeMatchesRepo ? 'healthy' : 'degraded',
      message: runtimeMatchesRepo
        ? `Running backend matches repo commit ${repoStatus?.shortCommit || runtime.loadedShortCommit || 'unknown'}.`
        : `Running backend is on ${runtime.loadedShortCommit || 'unknown'} while repo is ${repoStatus?.shortCommit || 'unknown'}. Restart is required for backend changes to go live.`,
      bootedAt: runtime.bootedAt,
      pid: runtime.pid,
      loadedCommit: runtime.loadedCommit,
      loadedShortCommit: runtime.loadedShortCommit,
      repoCommit: repoStatus?.commit || null,
      repoShortCommit: repoStatus?.shortCommit || null,
      restartPending: Boolean(pendingRestart),
      expectedCommit: pendingRestart?.expectedCommit || null,
      expectedShortCommit: pendingRestart?.expectedShortCommit || null
    };

    const operational = dbReadyState === 1
      ? await require('./operationalHealthService').getOperationalHealth().catch(() => ({
          operations: { status: 'degraded', message: 'Device and automation health could not be verified.' }
        })) : {};
    const checks = { api, websocket, database, wakeWordWorker, reverseProxy, mqttBroker, deployment, ...this.getDirectRadioHealth(), ...operational };
    const hasDegraded = Object.values(checks).some((item) => item.status !== 'healthy');

    return {
      checkedAt,
      overallStatus: hasDegraded ? 'degraded' : 'healthy',
      checks,
      runtime,
      pendingRestart
    };
  }

  getDirectRadioHealth(env = process.env) {
    const { parseEnabledFlag } = require('./directRadioHelpers');
    const radioChecks = {};
    if (parseEnabledFlag(env.HOMEBRAIN_DIRECT_RADIOS_ENABLED, true)) {
      for (const protocol of ['zigbee', 'zwave']) {
        const radio = this.directRadioService[protocol];
        const expected = parseEnabledFlag(env[`HOMEBRAIN_${protocol.toUpperCase()}_ENABLED`], true)
          && (this.directRadioService.detected?.[protocol] || radio?.controller || radio?.driver || radio?.error);
        if (expected) {
          radioChecks[protocol] = {
            status: radio?.started === true ? 'healthy' : 'degraded',
            message: radio?.started === true ? `${protocol} controller is running.` : (radio?.error || `${protocol} controller is not running.`)
          };
        }
      }
    }
    return radioChecks;
  }

  getJobPath(jobId) {
    return path.join(this.jobsDir, `${normalizeDeployJobId(jobId)}.json`);
  }

  getLogPath(jobId) {
    return path.join(this.jobsDir, `${normalizeDeployJobId(jobId)}.log`);
  }

  async writePendingRestart(payload) {
    await this.initialize();
    await fsp.writeFile(this.pendingRestartPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return payload;
  }

  async readPendingRestart() {
    await this.initialize();
    try {
      const raw = await fsp.readFile(this.pendingRestartPath, 'utf8');
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  async clearPendingRestart() {
    await this.initialize();
    await fsp.rm(this.pendingRestartPath, { force: true });
  }

  async runCommand(command, args, options = {}) {
    const invocation = normalizeProcessInvocation(command, args);
    const cwd = options.cwd || this.projectRoot;
    const env = { ...process.env, ...(options.env || {}) };
    const captureStdout = options.captureStdout !== false;
    const timeoutMs = normalizeCommandTimeout(options.timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS);

    return new Promise((resolve, reject) => {
      // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process -- executable and argv are validated above; shell execution is explicitly disabled.
      const child = spawn(invocation.command, invocation.args, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true
      });

      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (handler, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        handler(value);
      };
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        finish(reject, new Error(`Command timed out after ${Math.round(timeoutMs / 1000)} seconds`));
      }, timeoutMs);

      child.stdout.on('data', (chunk) => {
        if (captureStdout) {
          stdout = appendBoundedOutput(stdout, chunk);
        }
      });

      child.stderr.on('data', (chunk) => {
        stderr = appendBoundedOutput(stderr, chunk);
      });

      child.on('error', (error) => {
        finish(reject, error);
      });

      child.on('close', (code) => {
        if (code === 0) {
          finish(resolve, {
            code,
            stdout: trimStdout(stdout),
            stderr: trimStdout(stderr)
          });
          return;
        }

        const err = new Error(
          `Command failed (${invocation.command} ${invocation.args.join(' ')}): ${trimStdout(stderr) || `exit ${code}`}`
        );
        err.code = code;
        err.stderr = trimStdout(stderr);
        err.stdout = trimStdout(stdout);
        finish(reject, err);
      });
    });
  }

  async runLoggedCommand(jobId, stepName, command, args, options = {}) {
    const invocation = normalizeProcessInvocation(command, args);
    const cwd = options.cwd || this.projectRoot;
    const env = { ...process.env, ...(options.env || {}) };
    const timeoutMs = normalizeCommandTimeout(options.timeoutMs, DEFAULT_LOGGED_COMMAND_TIMEOUT_MS);
    await this.appendJobLog(
      jobId,
      `\n[${new Date().toISOString()}] [${stepName}] Running: ${invocation.command} ${invocation.args.join(' ')}\n`
    );

    const log = fs.createWriteStream(this.getLogPath(jobId), { flags: 'a' });
    const logFinished = finished(log);
    // The open or a later write may fail before the subprocess emits close.
    logFinished.catch(() => {});
    try {
      return await new Promise((resolve, reject) => {
        // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process -- validated executable and argv; no shell.
        const child = spawn(invocation.command, invocation.args, {
          cwd, env, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true
        });
        if (options.background && child.pid) {
          try { os.setPriority(child.pid, 10); } catch { /* Platform may not support child priorities. */ }
        }
        const stop = () => {
          child.kill('SIGTERM');
          child.stdout.resume();
          child.stderr.resume();
        };
        const timer = setTimeout(() => {
          stop();
          reject(new Error(`Step "${stepName}" timed out after ${Math.round(timeoutMs / 1000)} seconds`));
        }, timeoutMs);
        const pipeChunk = (prefix, chunk) => {
          if (log.destroyed || log.writableEnded) return;
          if (!log.write(`[${new Date().toISOString()}] [${stepName}] ${prefix}${chunk}`)) {
            child.stdout.pause();
            child.stderr.pause();
          }
        };
        log.on('drain', () => { child.stdout.resume(); child.stderr.resume(); });
        log.once('error', error => {
          clearTimeout(timer);
          stop();
          reject(error);
        });
        child.stdout.setEncoding('utf8').on('data', chunk => pipeChunk('', chunk));
        child.stderr.setEncoding('utf8').on('data', chunk => pipeChunk('ERR: ', chunk));
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('close', code => {
          clearTimeout(timer);
          if (code === 0) resolve({ code });
          else reject(new Error(`Step "${stepName}" failed with exit code ${code}`));
        });
      });
    } finally {
      log.end();
      await logFinished;
    }
  }

  getSafeGitArgs(args = []) {
    return ['-c', `safe.directory=${this.projectRoot}`, ...args];
  }

  async getClientDistStatusLines() {
    const result = await this.runCommand(
      'git',
      this.getSafeGitArgs(['--no-optional-locks', 'status', '--porcelain', '--', 'client/dist'])
    );

    return (result.stdout || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }

  getClientDistPath() {
    return path.join(this.projectRoot, 'client', 'dist');
  }

  async isPathWritable(targetPath, { probeCreate = false } = {}) {
    try {
      await fsp.access(targetPath, fs.constants.W_OK);
    } catch (error) {
      return false;
    }

    if (!probeCreate) {
      return true;
    }

    let stat;
    try {
      stat = await fsp.stat(targetPath);
    } catch (error) {
      return false;
    }

    if (!stat.isDirectory()) {
      return true;
    }

    const probeFile = path.join(
      targetPath,
      `.homebrain-write-probe-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );

    try {
      await fsp.writeFile(probeFile, '');
      await fsp.unlink(probeFile);
      return true;
    } catch (error) {
      return false;
    }
  }

  async ensureWritableClientDist({ jobId = null } = {}) {
    const log = async (message) => {
      if (!jobId) return;
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [Ensure client dist permissions] ${message}\n`
      );
    };

    const distPath = this.getClientDistPath();
    if (!fs.existsSync(distPath)) {
      await log('client/dist does not exist yet; skipping permission check.');
      return { checked: false, repaired: false, missing: true };
    }

    const getCheckTargets = () => [distPath, path.join(distPath, 'assets')].filter((value) => fs.existsSync(value));
    const findNonWritable = async () => {
      const paths = [];
      for (const target of getCheckTargets()) {
        if (!(await this.isPathWritable(target, { probeCreate: true }))) {
          paths.push(target);
        }
      }
      return paths;
    };
    const recreateDistDirectory = async () => {
      const quarantinePath = path.join(
        path.dirname(distPath),
        `dist.quarantine.${new Date().toISOString().replace(/[:.]/g, '-')}`
      );

      await fsp.rename(distPath, quarantinePath);
      await fsp.mkdir(distPath, { recursive: true });
      await log(
        `Replaced non-writable client/dist with a clean directory and quarantined prior contents at ${quarantinePath}.`
      );

      return quarantinePath;
    };

    let nonWritablePaths = await findNonWritable();
    if (nonWritablePaths.length === 0) {
      return { checked: true, repaired: false, missing: false };
    }

    const relativePaths = nonWritablePaths.map((target) => path.relative(this.projectRoot, target) || target);
    await log(`Detected non-writable path(s): ${relativePaths.join(', ')}. Attempting repair.`);

    try {
      const user = trimStdout((await this.runCommand('id', ['-un'])).stdout);
      const group = trimStdout((await this.runCommand('id', ['-gn'])).stdout);
      if (!/^[a-z_][a-z0-9_.-]{0,127}$/i.test(user) || !/^[a-z_][a-z0-9_.-]{0,127}$/i.test(group)) {
        throw new Error('Unable to determine a safe deploy user and group');
      }
      await this.runCommand('sudo', ['-n', 'chown', '-R', `${user}:${group}`, 'client/dist'], {
        cwd: this.projectRoot,
        captureStdout: false
      });
      await this.runCommand('sudo', ['-n', 'chmod', '-R', 'u+rwX', 'client/dist'], {
        cwd: this.projectRoot,
        captureStdout: false
      });
    } catch (error) {
      await log(`sudo repair failed (${error.message}). Falling back to dist directory replacement.`);
      try {
        await recreateDistDirectory();
        nonWritablePaths = await findNonWritable();
        if (nonWritablePaths.length === 0) {
          await log('client/dist permissions repaired via directory replacement.');
          return { checked: true, repaired: true, missing: false, replaced: true };
        }
      } catch (replacementError) {
        throw new Error(
          `client/dist is not writable and fallback replacement failed: ${replacementError.message}`
        );
      }

      throw new Error('client/dist remains non-writable after fallback replacement.');
    }

    nonWritablePaths = await findNonWritable();
    if (nonWritablePaths.length > 0) {
      await log('client/dist is still not writable after sudo repair; replacing directory.');
      try {
        await recreateDistDirectory();
      } catch (replacementError) {
        throw new Error(
          `client/dist remains non-writable after repair and replacement failed: ${replacementError.message}`
        );
      }

      nonWritablePaths = await findNonWritable();
      if (nonWritablePaths.length > 0) {
        throw new Error('client/dist remains non-writable after automatic repair and replacement.');
      }

      await log('client/dist permissions repaired via directory replacement.');
      return { checked: true, repaired: true, missing: false, replaced: true };
    }

    await log('client/dist permissions repaired.');
    return { checked: true, repaired: true, missing: false };
  }

  getDependencyArtifactPaths() {
    return DEPENDENCY_ARTIFACT_PATHS
      .map((relativePath) => ({
        relativePath,
        absolutePath: path.join(this.projectRoot, relativePath)
      }))
      .filter((entry) => fs.existsSync(entry.absolutePath));
  }

  async ensureWritableDependencyArtifacts({ jobId = null } = {}) {
    const log = async (message) => {
      if (!jobId) return;
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [Ensure dependency permissions] ${message}\n`
      );
    };

    const artifacts = this.getDependencyArtifactPaths();
    if (artifacts.length === 0) {
      await log('No dependency artifacts exist yet; skipping permission check.');
      return { checked: false, repaired: false, missing: true };
    }

    const getCheckTargets = () => {
      const targets = [];
      artifacts.forEach((artifact) => {
        targets.push(artifact);
        const binPath = path.join(artifact.absolutePath, '.bin');
        if (fs.existsSync(binPath)) {
          targets.push({
            relativePath: path.join(artifact.relativePath, '.bin'),
            absolutePath: binPath
          });
        }
      });
      return targets;
    };

    const findNonWritable = async () => {
      const paths = [];
      for (const target of getCheckTargets()) {
        if (!(await this.isPathWritable(target.absolutePath, { probeCreate: true }))) {
          paths.push(target);
        }
      }
      return paths;
    };

    let nonWritablePaths = await findNonWritable();
    if (nonWritablePaths.length === 0) {
      await log(`Dependency artifacts are writable: ${artifacts.map((entry) => entry.relativePath).join(', ')}.`);
      return { checked: true, repaired: false, missing: false };
    }

    await log(
      `Detected non-writable dependency artifact(s): ${nonWritablePaths.map((entry) => entry.relativePath).join(', ')}. Attempting sudo ownership repair.`
    );

    const user = trimStdout((await this.runCommand('id', ['-un'])).stdout);
    const group = trimStdout((await this.runCommand('id', ['-gn'])).stdout);
    if (!user || !group) {
      throw new Error('Unable to determine deploy user and group for dependency ownership repair.');
    }

    const artifactArgs = artifacts.map((entry) => entry.relativePath);
    try {
      await this.runCommand('sudo', ['-n', 'chown', '-R', `${user}:${group}`, ...artifactArgs], {
        cwd: this.projectRoot,
        captureStdout: false
      });
      await this.runCommand('sudo', ['-n', 'chmod', '-R', 'u+rwX', ...artifactArgs], {
        cwd: this.projectRoot,
        captureStdout: false
      });
    } catch (error) {
      throw new Error(`Unable to repair dependency artifact permissions: ${error.message}`);
    }

    nonWritablePaths = await findNonWritable();
    if (nonWritablePaths.length > 0) {
      throw new Error(
        `Dependency artifacts remain non-writable after repair: ${nonWritablePaths.map((entry) => entry.relativePath).join(', ')}`
      );
    }

    await log(`Dependency artifact permissions repaired for ${artifactArgs.join(', ')}.`);
    return { checked: true, repaired: true, missing: false };
  }

  async cleanupClientDistArtifacts({ jobId = null } = {}) {
    const log = async (message) => {
      if (!jobId) return;
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [Clean client dist artifacts] ${message}\n`
      );
    };

    await this.ensureWritableClientDist({ jobId });

    const changes = await this.getClientDistStatusLines();
    if (changes.length === 0) {
      return { cleaned: false };
    }

    await log(`Detected ${changes.length} generated change(s) in client/dist; resetting.`);

    const runGitNoOutput = (args) => this.runCommand(
      'git',
      this.getSafeGitArgs(args),
      { captureStdout: false }
    );

    try {
      await runGitNoOutput(['restore', '--source=HEAD', '--worktree', '--staged', '--', 'client/dist']);
    } catch (error) {
      await log(`"git restore" failed (${error.message}); trying fallback.`);
      await runGitNoOutput(['reset', '--', 'client/dist']).catch(() => {});
      await runGitNoOutput(['checkout', '--', 'client/dist']);
    }

    await runGitNoOutput(['clean', '-fd', '--', 'client/dist']).catch(async (error) => {
      await log(`WARN: git clean failed: ${error.message}`);
    });

    const remaining = await this.getClientDistStatusLines();
    if (remaining.length > 0) {
      throw new Error(`Unable to clean generated client/dist artifacts (${remaining.length} changes remain).`);
    }

    await log('client/dist artifacts normalized.');
    return { cleaned: true };
  }

  async getRepoStatus() {
    await this.initialize();

    const runGit = async (args, fallback = '') => {
      try {
        const result = await this.runCommand('git', this.getSafeGitArgs(args));
        return result.stdout || fallback;
      } catch (error) {
        return fallback;
      }
    };

    const [branch, commit, shortCommit, remote, upstream, statusOutput] = await Promise.all([
      runGit(['rev-parse', '--abbrev-ref', 'HEAD'], 'unknown'),
      runGit(['rev-parse', 'HEAD'], ''),
      runGit(['rev-parse', '--short', 'HEAD'], ''),
      runGit(['config', '--get', 'remote.origin.url'], ''),
      runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], ''),
      // A dashboard status refresh must not hold the index lock needed by a deployment.
      runGit(['--no-optional-locks', 'status', '--porcelain'], '')
    ]);

    const rawDirtyEntries = statusOutput
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const ignoredDirtyEntries = rawDirtyEntries.filter((entry) => this.isIgnorableDirtyEntry(entry));
    const dirtyEntries = rawDirtyEntries.filter((entry) => !this.isIgnorableDirtyEntry(entry));

    let ahead = 0;
    let behind = 0;
    if (upstream) {
      const aheadBehind = await runGit(['rev-list', '--left-right', '--count', `${upstream}...HEAD`], '');
      const [behindCount, aheadCount] = aheadBehind.split('\t').map((value) => Number(value || 0));
      behind = Number.isFinite(behindCount) ? behindCount : 0;
      ahead = Number.isFinite(aheadCount) ? aheadCount : 0;
    }

    return {
      branch,
      commit,
      shortCommit,
      remote,
      upstream,
      dirty: dirtyEntries.length > 0,
      dirtyEntries,
      ignoredDirtyEntries,
      rawDirtyEntries,
      ahead,
      behind,
      projectRoot: this.projectRoot
    };
  }

  normalizeStatusEntryPath(entry = '') {
    const raw = String(entry || '').trim();
    if (!raw) {
      return '';
    }

    const withoutPrefix = raw.replace(/^[A-Z? !]{1,2}\s+/, '').trim();
    if (withoutPrefix.includes(' -> ')) {
      const parts = withoutPrefix.split(' -> ');
      return (parts[parts.length - 1] || '').trim();
    }
    return withoutPrefix;
  }

  isIgnorableDirtyEntry(entry = '') {
    const filePath = this.normalizeStatusEntryPath(entry);
    if (!filePath) {
      return false;
    }
    const lowerPath = filePath.toLowerCase();
    const isWakeWordArtifact = filePath.startsWith('server/public/wake-words/')
      && (
        lowerPath.endsWith('.onnx')
        || lowerPath.endsWith('.onnx.data')
        || lowerPath.endsWith('.tflite')
        || lowerPath.endsWith('.ppn')
      );

    return filePath.startsWith('client/dist/')
      || filePath.startsWith('client/dist.quarantine.')
      || filePath.startsWith('server/data/elevenlabs-cache/')
      || filePath.startsWith('server/data/system-backup/')
      || isWakeWordArtifact
      || filePath.startsWith('server/data/wall-panel-ota/');
  }

  getBlockingDirtyEntries(repoStatus = null) {
    const entries = Array.isArray(repoStatus?.dirtyEntries) ? repoStatus.dirtyEntries : [];
    return entries.filter((entry) => !this.isIgnorableDirtyEntry(entry));
  }

  async autoStashDirtyChanges({ jobId = null, repoStatus = null } = {}) {
    const log = async (message) => {
      if (!jobId) return;
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [Auto-stash local changes] ${message}\n`
      );
    };

    let currentStatus = repoStatus || await this.getRepoStatus();
    let blockingEntries = this.getBlockingDirtyEntries(currentStatus);
    const initialDirtyCount = blockingEntries.length;
    if (blockingEntries.length === 0) {
      await log('No blocking dirty entries found; skipping auto-stash.');
      return {
        applied: false,
        dirtyCount: 0,
        stashRef: null
      };
    }

    await log(`Detected ${blockingEntries.length} non-dist local change(s); creating automatic stash backup.`);
    await log(`Dirty entries: ${blockingEntries.slice(0, 40).join(', ')}${blockingEntries.length > 40 ? ' ...' : ''}`);

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const stashMessage = `homebrain-auto-stash-${stamp}`;
    const stashResult = await this.runCommand(
      'git',
      this.getSafeGitArgs(['stash', 'push', '-u', '-m', stashMessage])
    );
    const stashOutput = trimStdout(stashResult.stdout || stashResult.stderr || '');
    await log(`git stash output: ${stashOutput || '(no output)'}`);

    let stashRef = null;
    try {
      const latestStash = await this.runCommand(
        'git',
        this.getSafeGitArgs(['stash', 'list', '--max-count=1'])
      );
      const firstLine = (latestStash.stdout || '').split('\n').map((line) => line.trim()).filter(Boolean)[0] || '';
      const match = firstLine.match(/^(stash@\{\d+\})\s*:/);
      stashRef = match ? match[1] : null;
      if (stashRef) {
        await log(`Latest stash reference: ${stashRef}`);
      }
    } catch (error) {
      await log(`WARN: Unable to read stash list after auto-stash: ${error.message}`);
    }

    currentStatus = await this.getRepoStatus();
    blockingEntries = this.getBlockingDirtyEntries(currentStatus);
    if (blockingEntries.length > 0) {
      throw new Error('Repository still has non-dist local changes after automatic stash.');
    }

    return {
      applied: true,
      dirtyCount: initialDirtyCount,
      stashRef
    };
  }

  async writeLatestJobRef(jobId) {
    await this.initialize();
    await fsp.writeFile(this.latestJobRefPath, `${jobId}\n`, 'utf8');
  }

  async readLatestJobRef() {
    await this.initialize();
    try {
      const value = await fsp.readFile(this.latestJobRefPath, 'utf8');
      return value.trim() || null;
    } catch (error) {
      return null;
    }
  }

  async writeJob(job) {
    await this.initialize();
    const filePath = this.getJobPath(job.id);
    await fsp.writeFile(filePath, `${JSON.stringify(job, null, 2)}\n`, 'utf8');
  }

  async readJob(jobId) {
    await this.initialize();
    const filePath = this.getJobPath(jobId);
    const raw = await fsp.readFile(filePath, 'utf8');
    const job = JSON.parse(raw);
    const logTail = await this.readJobLogTail(jobId);
    return { ...job, logTail };
  }

  async readJobFile(jobId) {
    await this.initialize();
    const filePath = this.getJobPath(jobId);
    const raw = await fsp.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  }

  async updateJob(jobId, updater) {
    const current = await this.readJobFile(jobId).catch(() => null);
    if (!current) {
      return null;
    }
    const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
    const merged = {
      ...current,
      ...next,
      updatedAt: new Date().toISOString()
    };
    await this.writeJob(merged);
    return merged;
  }

  async appendJobLog(jobId, text) {
    await this.initialize();
    const filePath = this.getLogPath(jobId);
    await fsp.appendFile(filePath, text, 'utf8');
  }

  async readJobLogTail(jobId, maxBytes = MAX_LOG_TAIL_BYTES) {
    const filePath = this.getLogPath(jobId);

    try {
      const stat = await fsp.stat(filePath);
      const size = stat.size || 0;
      const start = size > maxBytes ? size - maxBytes : 0;
      const handle = await fsp.open(filePath, 'r');
      try {
        const length = size - start;
        if (length <= 0) {
          return '';
        }
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, start);
        return buffer.toString('utf8');
      } finally {
        await handle.close();
      }
    } catch (error) {
      return '';
    }
  }

  async reconcileLatestRunningJob(job, { pendingRestart = undefined, repoStatus = null, runtime = null } = {}) {
    if (!job || job.status !== 'running') {
      return job;
    }

    const restartStep = Array.isArray(job.steps)
      ? job.steps.find((step) => step.name === 'Restart services' && step.status === 'running')
      : null;

    if (!restartStep) {
      return this.reconcileInterruptedRunningJob(job, { repoStatus, runtime });
    }

    const resolvedPendingRestart = pendingRestart === undefined
      ? await this.readPendingRestart()
      : pendingRestart;
    if (resolvedPendingRestart) {
      return job;
    }

    const resolvedRepoStatus = repoStatus || await this.getRepoStatus().catch(() => null);
    const resolvedRuntime = runtime || await this.getRuntimeInfo(resolvedRepoStatus).catch(() => null);
    if (!resolvedRuntime) {
      return job;
    }

    const jobStartedAtMs = parseTimestampMs(job.startedAt || restartStep.updatedAt || job.updatedAt);
    const runtimeBootedAtMs = parseTimestampMs(resolvedRuntime.bootedAt);
    if (
      jobStartedAtMs !== null
      && runtimeBootedAtMs !== null
      && runtimeBootedAtMs < jobStartedAtMs
    ) {
      return job;
    }

    const expectedCommit = job.repoAfter?.commit || null;
    const expectedShortCommit = job.repoAfter?.shortCommit
      || (expectedCommit ? expectedCommit.slice(0, 7) : null);
    const runtimeCommit = resolvedRuntime.loadedCommit || null;
    const runtimeShortCommit = resolvedRuntime.loadedShortCommit
      || (runtimeCommit ? runtimeCommit.slice(0, 7) : 'unknown');

    if (expectedCommit && runtimeCommit && runtimeCommit === expectedCommit) {
      await this.appendJobLog(
        job.id,
        `[${new Date().toISOString()}] [Restart services] Reconciled stale running deploy job after pending restart metadata was already cleared.\n`
      );
      await this.markStep(job.id, 'Restart services', 'completed');
      return this.finalizeJobSuccess(job.id, {
        job,
        repoAfter: job.repoAfter || resolvedRepoStatus || null
      });
    }

    const errorMessage = expectedCommit
      ? `Deployment metadata reconciled after restart handoff was cleared; running backend is ${runtimeShortCommit} instead of expected ${expectedShortCommit || 'unknown'}.`
      : 'Deployment metadata reconciled after restart handoff was cleared before completion could be verified.';

    await this.appendJobLog(
      job.id,
      `[${new Date().toISOString()}] [Restart services] Reconciled stale running deploy job: ${errorMessage}\n`
    );
    await this.markStep(job.id, 'Restart services', 'failed', errorMessage);
    return this.finalizeJobFailure(job.id, errorMessage, {
      job,
      repoAfter: resolvedRepoStatus || job.repoAfter || null
    });
  }

  async reconcileInterruptedRunningJob(job, { repoStatus = null, runtime = null } = {}) {
    const runningStep = Array.isArray(job.steps)
      ? job.steps.find((step) => step.status === 'running')
      : null;
    if (!runningStep) {
      return job;
    }

    const stepUpdatedAtMs = parseTimestampMs(runningStep.updatedAt || job.updatedAt || job.startedAt);
    const jobStartedAtMs = parseTimestampMs(job.startedAt || job.createdAt || job.updatedAt);
    if (stepUpdatedAtMs === null || jobStartedAtMs === null) {
      return job;
    }

    const resolvedRepoStatus = repoStatus || await this.getRepoStatus().catch(() => null);
    const resolvedRuntime = runtime || await this.getRuntimeInfo(resolvedRepoStatus).catch(() => null);
    const runtimeBootedAtMs = parseTimestampMs(resolvedRuntime?.bootedAt);
    if (runtimeBootedAtMs === null) {
      return job;
    }

    const bootedAfterJobStarted = runtimeBootedAtMs > jobStartedAtMs;
    const bootedAfterStepWasAbandoned = runtimeBootedAtMs > stepUpdatedAtMs;
    const abandonedLongEnough = Date.now() - stepUpdatedAtMs >= INTERRUPTED_JOB_RECONCILE_GRACE_MS;
    if (!bootedAfterJobStarted || !bootedAfterStepWasAbandoned || !abandonedLongEnough) {
      return job;
    }

    const runtimeShortCommit = resolvedRuntime?.loadedShortCommit
      || (resolvedRuntime?.loadedCommit ? resolvedRuntime.loadedCommit.slice(0, 7) : 'unknown');
    const errorMessage = `Deployment was interrupted while "${runningStep.name}" was running; backend restarted at ${resolvedRuntime.bootedAt} on commit ${runtimeShortCommit}. Run the deploy again to finish any remaining steps.`;

    await this.appendJobLog(
      job.id,
      `[${new Date().toISOString()}] [${runningStep.name}] Reconciled abandoned running deploy job: ${errorMessage}\n`
    );
    await this.markStep(job.id, runningStep.name, 'failed', errorMessage);
    return this.finalizeJobFailure(job.id, errorMessage, {
      job,
      repoAfter: resolvedRepoStatus || job.repoAfter || null
    });
  }

  async getLatestJob() {
    const latestJobId = await this.readLatestJobRef();
    if (!latestJobId) {
      return null;
    }
    try {
      const latest = await this.readJob(latestJobId);
      return await this.reconcileLatestRunningJob(latest);
    } catch (error) {
      return null;
    }
  }

  async getRunningJob() {
    const latest = await this.getLatestJob();
    if (!latest) {
      return null;
    }

    if (latest.status !== 'running') {
      return null;
    }

    const updatedAt = Date.parse(latest.updatedAt || '');
    if (Number.isFinite(updatedAt)) {
      const staleForMs = Date.now() - updatedAt;
      if (staleForMs > 2 * 60 * 60 * 1000) {
        await this.updateJob(latest.id, {
          status: 'failed',
          currentStep: 'failed',
          error: 'Deployment marked stale after timeout',
          completedAt: new Date().toISOString()
        });
        return null;
      }
    }

    return latest;
  }

  async finalizeJobSuccess(jobId, { job = null, repoAfter = null } = {}) {
    const currentJob = job || await this.readJobFile(jobId).catch(() => null);
    if (!currentJob) {
      return null;
    }

    const resolvedRepoAfter = repoAfter || await this.getRepoStatus().catch(() => currentJob.repoAfter || null);
    await this.updateJob(jobId, {
      status: 'completed',
      currentStep: 'completed',
      completedAt: new Date().toISOString(),
      repoAfter: resolvedRepoAfter,
      error: null
    });
    await this.appendJobLog(jobId, `[${new Date().toISOString()}] Deployment completed successfully\n`);

    void eventStreamService.publishSafe({
      type: 'deploy.completed',
      source: 'platform_deploy',
      category: 'deploy',
      payload: {
        jobId,
        preset: currentJob.options?.preset || 'safe',
        restartServices: Boolean(currentJob.options?.restartServices),
        repoCommit: resolvedRepoAfter?.shortCommit || null
      },
      tags: ['deploy', 'job']
    });

    return this.readJob(jobId).catch(() => null);
  }

  async finalizeJobFailure(jobId, errorMessage, { job = null, repoAfter = null } = {}) {
    const currentJob = job || await this.readJobFile(jobId).catch(() => null);
    if (!currentJob) {
      return null;
    }

    await this.updateJob(jobId, {
      status: 'failed',
      currentStep: 'failed',
      completedAt: new Date().toISOString(),
      repoAfter: repoAfter || currentJob.repoAfter || null,
      error: errorMessage || 'Deployment failed'
    });

    void eventStreamService.publishSafe({
      type: 'deploy.failed',
      source: 'platform_deploy',
      category: 'deploy',
      severity: 'error',
      payload: {
        jobId,
        preset: currentJob.options?.preset || 'safe',
        error: errorMessage || 'Deployment failed'
      },
      tags: ['deploy', 'job']
    });

    return this.readJob(jobId).catch(() => null);
  }

  sanitizeShellCommand(command) {
    if (typeof command !== 'string') {
      return '';
    }
    return command
      .replace(/\r?\n/g, '; ')
      .trim();
  }

  isSudoPromptRequiredOutput(output = '') {
    const normalized = String(output || '').toLowerCase();
    return normalized.includes('a password is required')
      || normalized.includes('no tty present')
      || normalized.includes('terminal is required')
      || normalized.includes('a terminal is required')
      || normalized.includes('sorry, you must have a tty')
      || normalized.includes('sorry, try again')
      || normalized.includes('authentication failure')
      || normalized.includes('incorrect password');
  }

  isSudoPermissionDeniedOutput(output = '') {
    const normalized = String(output || '').toLowerCase();
    return normalized.includes('is not in the sudoers file')
      || normalized.includes('not allowed to execute')
      || normalized.includes('may not run sudo');
  }

  async appendCapturedCommandOutput(jobId, stepName, result) {
    if (result?.stdout) {
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [${stepName}] ${result.stdout}${result.stdout.endsWith('\n') ? '' : '\n'}`
      );
    }

    if (result?.stderr) {
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [${stepName}] ERR: ${result.stderr}${result.stderr.endsWith('\n') ? '' : '\n'}`
      );
    }
  }

  makeSystemctlRestartNonBlocking(command) {
    if (typeof command !== 'string' || !command) {
      return '';
    }

    return command.replace(
      /\bsystemctl\s+(restart|try-restart|start)\b(?!\s+--no-block)/gi,
      'systemctl $1 --no-block'
    );
  }

  normalizeRestartCommandSegments(command, label = 'restart command') {
    const sanitized = this.sanitizeShellCommand(command);
    if (!sanitized) {
      return { segments: [], notes: [] };
    }

    const segments = [];
    const notes = [];

    for (const rawSegment of sanitized.split(';')) {
      const trimmed = rawSegment.trim();
      if (!trimmed) {
        continue;
      }

      if (/^sudo(?:\s+-n)?$/i.test(trimmed)) {
        notes.push(`Ignored invalid ${label} segment "${trimmed}" because it does not include a command.`);
        continue;
      }

      const nonInteractive = trimmed.replace(/\bsudo\s+(?!-n\b)/gi, 'sudo -n ');
      segments.push(this.makeSystemctlRestartNonBlocking(nonInteractive));
    }

    return { segments, notes };
  }

  commandRestartsHomebrain(command) {
    if (!command) {
      return false;
    }
    return /\bsystemctl\s+(?:restart|try-restart|start)\s+[^;]*\bhomebrain\b/i.test(command);
  }

  commandDirectlyRestartsHomebrain(command) {
    if (!command) {
      return false;
    }
    return /\bsystemctl\s+(?:restart|try-restart|start)\s+(?:--no-block\s+)?(?:[^\s;]+\s+)*homebrain(?:\.service)?(?:\s|$)/i
      .test(command);
  }

  commandStartsHomebrainRestartHelper(command) {
    if (!command) {
      return false;
    }
    return /\bsystemctl\s+(?:restart|try-restart|start)\s+(?:--no-block\s+)?(?:[^\s;]+\s+)*homebrain-restart-helper(?:\.service)?(?:\s|$)/i
      .test(command);
  }

  commandTargetsLegacyDiscoveryService(command) {
    if (!command || !this.legacyDiscoveryServiceName) {
      return false;
    }

    const escapedServiceName = this.legacyDiscoveryServiceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(
      `\\bsystemctl\\s+(?:restart|try-restart|start)\\s+(?:--no-block\\s+)?(?:[^\\s;]+\\s+)*${escapedServiceName}(?:\\.service)?(?:\\s|$)`,
      'i'
    ).test(command);
  }

  filterLegacyDiscoveryRestartSegments(restartSegments, label = 'restart command') {
    const segments = Array.isArray(restartSegments) ? restartSegments : [];
    const kept = [];
    const notes = [];

    segments.forEach((segment) => {
      if (this.commandTargetsLegacyDiscoveryService(segment)) {
        notes.push(
          `Ignored ${label} segment for legacy ${this.legacyDiscoveryServiceName}; discovery now runs inside the main HomeBrain service.`
        );
        return;
      }

      kept.push(segment);
    });

    return { segments: kept, notes };
  }

  protectCoreRestartSegments(restartSegments, label = 'core restart command') {
    const segments = Array.isArray(restartSegments) ? restartSegments : [];
    const notes = [];
    const hasDirectHomebrainRestart = segments.some((segment) => this.commandDirectlyRestartsHomebrain(segment));
    const hasRestartHelper = segments.some((segment) => this.commandStartsHomebrainRestartHelper(segment));

    if (!hasDirectHomebrainRestart || hasRestartHelper) {
      return { segments, notes };
    }

    const helperSegments = this.normalizeRestartCommandSegments(
      DEFAULT_CORE_RESTART_COMMAND,
      'default core restart command'
    ).segments;
    const protectedSegments = segments.filter((segment) => !this.commandDirectlyRestartsHomebrain(segment));

    for (const helperSegment of helperSegments) {
      if (!protectedSegments.includes(helperSegment)) {
        protectedSegments.push(helperSegment);
      }
    }

    notes.push(
      `Replaced direct homebrain restart in ${label} with homebrain-restart-helper so orphaned HomeBrain Node processes are cleaned before restart.`
    );

    return { segments: protectedSegments, notes };
  }

  runtimeBootedAfterRestartRequest(runtime, pendingRestart) {
    const requestedAtMs = parseTimestampMs(pendingRestart?.requestedAt);
    const bootedAtMs = parseTimestampMs(runtime?.bootedAt);

    if (requestedAtMs !== null && bootedAtMs !== null) {
      return bootedAtMs >= requestedAtMs;
    }

    if (requestedAtMs !== null) {
      return false;
    }

    const uptimeSeconds = typeof runtime?.uptimeSeconds === 'number' && Number.isFinite(runtime.uptimeSeconds)
      ? runtime.uptimeSeconds
      : null;
    return uptimeSeconds !== null && uptimeSeconds <= 300;
  }

  buildServiceRestartCommand() {
    if (isHardenedService()) {
      const invocation = hostControlInvocation('restart');
      const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
      return {
        fullCommand: [invocation.command, ...invocation.args].map(quote).join(' '),
        notes: ['Restart the administrator-owned HomeBrain unit through limited service control.']
      };
    }
    const commandParts = [];
    const notes = [];

    if (this.restartOllamaOnDeploy) {
      const normalizedOllama = this.normalizeRestartCommandSegments(
        this.defaultOllamaRestartCommand,
        'HOMEBRAIN_DEPLOY_OLLAMA_RESTART_CMD'
      );
      notes.push(...normalizedOllama.notes);
      normalizedOllama.segments.forEach((segment) => {
        commandParts.push(`${segment} || true`);
      });
    }

    let normalizedCustomRestart = this.normalizeRestartCommandSegments(
      this.customRestartCommand,
      'HOMEBRAIN_DEPLOY_RESTART_CMD'
    );
    notes.push(...normalizedCustomRestart.notes);
    const filteredCustomRestart = this.filterLegacyDiscoveryRestartSegments(
      normalizedCustomRestart.segments,
      'HOMEBRAIN_DEPLOY_RESTART_CMD'
    );
    notes.push(...filteredCustomRestart.notes);
    normalizedCustomRestart = {
      ...normalizedCustomRestart,
      segments: filteredCustomRestart.segments
    };
    const customRestart = normalizedCustomRestart.segments.join('; ');
    if (customRestart) {
      if (this.commandRestartsHomebrain(customRestart)) {
        notes.push(
          'Ignored HOMEBRAIN_DEPLOY_RESTART_CMD because it restarts homebrain. ' +
          'Use HOMEBRAIN_DEPLOY_CORE_RESTART_CMD for full restart override.'
        );
      } else {
        commandParts.push(...normalizedCustomRestart.segments);
      }
    }

    let normalizedCoreRestart = this.normalizeRestartCommandSegments(
      this.coreRestartCommand,
      'HOMEBRAIN_DEPLOY_CORE_RESTART_CMD'
    );
    notes.push(...normalizedCoreRestart.notes);
    if (normalizedCoreRestart.segments.length === 0) {
      normalizedCoreRestart = this.normalizeRestartCommandSegments(
        DEFAULT_CORE_RESTART_COMMAND,
        'default core restart command'
      );
      notes.push(...normalizedCoreRestart.notes);
    }
    const filteredCoreRestart = this.filterLegacyDiscoveryRestartSegments(
      normalizedCoreRestart.segments,
      normalizedCoreRestart.segments.length > 0 ? 'HOMEBRAIN_DEPLOY_CORE_RESTART_CMD' : 'default core restart command'
    );
    notes.push(...filteredCoreRestart.notes);
    normalizedCoreRestart = {
      ...normalizedCoreRestart,
      segments: filteredCoreRestart.segments
    };
    if (normalizedCoreRestart.segments.length === 0) {
      notes.push(
        'Fell back to the default core restart command because the configured core restart only targeted legacy services.'
      );
      normalizedCoreRestart = this.normalizeRestartCommandSegments(
        DEFAULT_CORE_RESTART_COMMAND,
        'default core restart command'
      );
      notes.push(...normalizedCoreRestart.notes);
    }
    const protectedCoreRestart = this.protectCoreRestartSegments(
      normalizedCoreRestart.segments,
      normalizedCoreRestart.segments.length > 0 ? 'HOMEBRAIN_DEPLOY_CORE_RESTART_CMD' : 'default core restart command'
    );
    notes.push(...protectedCoreRestart.notes);
    normalizedCoreRestart = {
      ...normalizedCoreRestart,
      segments: protectedCoreRestart.segments
    };
    commandParts.push(...normalizedCoreRestart.segments);

    return {
      fullCommand: commandParts.join('; '),
      notes
    };
  }

  async triggerServiceRestart(jobId = null, options = {}) {
    const { fullCommand, notes } = this.buildServiceRestartCommand();
    const repoStatus = options.repoStatus || await this.getRepoStatus().catch(() => null);
    const actor = typeof options.actor === 'string' && options.actor.trim()
      ? options.actor.trim()
      : 'unknown';
    const source = typeof options.source === 'string' && options.source.trim()
      ? options.source.trim()
      : (jobId ? 'deploy' : 'manual');
    const alexaBrokerRestart = await this.alexaBrokerService.prepareForHostRestart();
    const pendingRestart = await this.writePendingRestart({
      jobId: jobId || null,
      actor,
      source,
      requestedAt: new Date().toISOString(),
      expectedCommit: repoStatus?.commit || null,
      expectedShortCommit: repoStatus?.shortCommit || null,
      command: fullCommand
    });

    if (jobId) {
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [restart] Triggering service restart command: ${fullCommand}\n`
      );
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [restart] Alexa broker resume after restart: ${alexaBrokerRestart.shouldResume ? 'yes' : 'no'}\n`
      );
      for (const note of notes) {
        await this.appendJobLog(jobId, `[${new Date().toISOString()}] [restart] ${note}\n`);
      }
    }

    try {
      await new Promise((resolve, reject) => {
        const child = this.spawnProcess('bash', ['-lc', fullCommand], {
          cwd: this.projectRoot,
          env: process.env,
          detached: true,
          stdio: 'ignore'
        });
        let settled = false;
        child.once('error', (error) => {
          if (settled) {
            return;
          }
          settled = true;
          reject(error);
        });
        child.once('spawn', () => {
          if (settled) {
            return;
          }
          settled = true;
          if (typeof child.unref === 'function') {
            child.unref();
          }
          resolve(child.pid || null);
        });
      });
    } catch (error) {
      await this.clearPendingRestart().catch(() => {});
      if (jobId) {
        await this.appendJobLog(
          jobId,
          `[${new Date().toISOString()}] [restart] FAILED: ${error.message}\n`
        );
      }
      throw error;
    }

    void eventStreamService.publishSafe({
      type: 'deploy.services_restart_triggered',
      source: 'platform_deploy',
      category: 'deploy',
      payload: {
        jobId: jobId || null,
        command: fullCommand
      },
      tags: ['deploy', 'restart']
    });

    return pendingRestart;
  }

  async finalizePendingRestart() {
    const pendingRestart = await this.readPendingRestart();
    if (!pendingRestart) {
      return { finalized: false };
    }

    const runtime = await this.getRuntimeInfo();
    const repoStatus = await this.getRepoStatus().catch(() => null);
    const runtimeCommit = runtime.loadedCommit || null;
    const expectedCommit = pendingRestart.expectedCommit || null;
    const expectedShortCommit = pendingRestart.expectedShortCommit
      || (expectedCommit ? expectedCommit.slice(0, 7) : null);
    const runtimeMatchesExpectedCommit = !expectedCommit
      || (runtimeCommit && runtimeCommit === expectedCommit);
    const runtimeBootedAfterRequest = this.runtimeBootedAfterRestartRequest(runtime, pendingRestart);

    if (!runtimeBootedAfterRequest) {
      return {
        finalized: false,
        waitingForRuntime: true,
        pendingRestart,
        runtime,
        repoStatus
      };
    }

    if (!pendingRestart.jobId) {
      await this.clearPendingRestart();
      return {
        finalized: true,
        success: runtimeMatchesExpectedCommit,
        pendingRestart,
        runtime,
        repoStatus
      };
    }

    const job = await this.readJobFile(pendingRestart.jobId).catch(() => null);
    if (!job) {
      await this.clearPendingRestart();
      return {
        finalized: true,
        success: runtimeMatchesExpectedCommit,
        pendingRestart,
        runtime,
        repoStatus,
        jobMissing: true
      };
    }

    await this.appendJobLog(
      pendingRestart.jobId,
      `[${new Date().toISOString()}] [Restart services] Backend process booted: `
      + `pid=${runtime.pid} commit=${runtime.loadedShortCommit || 'unknown'} `
      + `bootedAt=${runtime.bootedAt}\n`
    );

    if (runtimeMatchesExpectedCommit) {
      await this.markStep(pendingRestart.jobId, 'Restart services', 'completed');
      await this.finalizeJobSuccess(pendingRestart.jobId, {
        job,
        repoAfter: repoStatus || job.repoAfter || null
      });
      await this.clearPendingRestart();
      return {
        finalized: true,
        success: true,
        pendingRestart,
        runtime,
        repoStatus
      };
    }

    const errorMessage = expectedCommit
      ? `HomeBrain restarted, but loaded commit ${runtime.loadedShortCommit || 'unknown'} does not match expected ${expectedShortCommit}.`
      : 'HomeBrain restarted, but the loaded commit could not be verified.';

    await this.markStep(pendingRestart.jobId, 'Restart services', 'failed', errorMessage);
    await this.appendJobLog(
      pendingRestart.jobId,
      `[${new Date().toISOString()}] [Restart services] FAILED: ${errorMessage}\n`
    );
    await this.finalizeJobFailure(pendingRestart.jobId, errorMessage, {
      job,
      repoAfter: repoStatus || job.repoAfter || null
    });
    await this.clearPendingRestart();

    return {
      finalized: true,
      success: false,
      pendingRestart,
      runtime,
      repoStatus,
      error: errorMessage
    };
  }

  async startDeploy(options = {}, actor = 'unknown') {
    if (this.startDeployInProgress) {
      const running = await this.getRunningJob().catch(() => null);
      const error = new Error('A deployment job is already being started');
      error.code = 'DEPLOY_RUNNING';
      error.job = running;
      throw error;
    }

    this.startDeployInProgress = true;
    try {
      await this.initialize();
      const running = await this.getRunningJob();
      if (running) {
        const error = new Error('A deployment job is already running');
        error.code = 'DEPLOY_RUNNING';
        error.job = running;
        throw error;
      }

      if (this.autoCleanClientDist) {
        await this.cleanupClientDistArtifacts().catch(() => {});
      }

      const resolvedOptions = this.resolveDeployOptions(options);
      let repoStatus = await this.getRepoStatus();
      if ((repoStatus.ignoredDirtyEntries || []).length > 0) {
        // Normalize generated frontend artifacts up front so deploy start/pull
        // is not blocked by hashed client/dist churn.
        await this.cleanupClientDistArtifacts().catch(() => {});
        repoStatus = await this.getRepoStatus();
      }
      const allowDirty = resolvedOptions.allowDirty === true;
      if (repoStatus.dirty && !allowDirty) {
        const blockingDirtyEntries = (repoStatus.dirtyEntries || []).filter(
          (entry) => !this.isIgnorableDirtyEntry(entry)
        );

        if (blockingDirtyEntries.length === 0 && (repoStatus.ignoredDirtyEntries || []).length > 0) {
          // Dist-only dirtiness is common after client builds; normalize and re-check.
          await this.cleanupClientDistArtifacts().catch(() => {});
          repoStatus = await this.getRepoStatus();
        }

        const blockingAfterCleanup = (repoStatus.dirtyEntries || []).filter(
          (entry) => !this.isIgnorableDirtyEntry(entry)
        );

        if (blockingAfterCleanup.length > 0) {
          if (!resolvedOptions.autoRecoverDirtyRepo) {
            const error = new Error(
              'Repository has uncommitted non-dist changes and auto-recovery is disabled. ' +
              'Commit/stash first, enable allowDirty, or enable autoRecoverDirtyRepo.'
            );
            error.code = 'REPO_DIRTY';
            error.repoStatus = {
              ...repoStatus,
              blockingDirtyEntries: blockingAfterCleanup
            };
            throw error;
          }
        }
      }

      const job = {
        id: crypto.randomUUID(),
        actor,
        status: 'running',
        currentStep: 'queued',
        steps: [],
        options: {
          preset: resolvedOptions.preset,
          allowDirty,
          autoRecoverDirtyRepo: resolvedOptions.autoRecoverDirtyRepo,
          installDependencies: resolvedOptions.installDependencies,
          runServerTests: resolvedOptions.runServerTests,
          runClientLint: resolvedOptions.runClientLint,
          restartServices: resolvedOptions.restartServices
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        completedAt: null,
        error: null,
        repoBefore: repoStatus,
        repoAfter: null
      };

      await this.writeJob(job);
      await this.writeLatestJobRef(job.id);
      await this.appendJobLog(job.id, `[${new Date().toISOString()}] Deployment job created by ${actor}\n`);

      void eventStreamService.publishSafe({
        type: 'deploy.started',
        source: 'platform_deploy',
        category: 'deploy',
        payload: {
          jobId: job.id,
          actor,
          preset: job.options?.preset || 'safe',
          allowDirty: Boolean(job.options?.allowDirty),
          restartServices: Boolean(job.options?.restartServices)
        },
        tags: ['deploy', 'job']
      });

      void this.executeJob(job.id);
      return this.readJob(job.id);
    } finally {
      this.startDeployInProgress = false;
    }
  }

  async markStep(jobId, stepName, status, error = null) {
    await this.updateJob(jobId, (current) => {
      const steps = Array.isArray(current.steps) ? [...current.steps] : [];
      const existingIndex = steps.findIndex((step) => step.name === stepName);
      const nextStep = {
        name: stepName,
        status,
        updatedAt: new Date().toISOString(),
        ...(error ? { error } : {})
      };
      if (existingIndex >= 0) {
        steps[existingIndex] = { ...steps[existingIndex], ...nextStep };
      } else {
        steps.push(nextStep);
      }
      return {
        steps,
        currentStep: stepName
      };
    });
  }

  async getDependencyInstallOptions() {
    const env = {};
    // Keep npm scratch I/O on the application volume on split-storage hubs.
    // On single-volume hubs npm continues to reuse its normal package cache.
    const [appVolume, homeVolume] = await Promise.all([fsp.stat(this.dataDir), fsp.stat(os.homedir()).catch(() => null)]);
    if (homeVolume && appVolume.dev !== homeVolume.dev) {
      if (!process.env.npm_config_cache && !process.env.NPM_CONFIG_CACHE) {
        const config = await this.runCommand('node', ['scripts/run-with-modern-node.js', 'npm', 'config', 'get', 'cache']);
        if (trimStdout(config.stdout) === path.join(os.homedir(), '.npm')) {
          env.npm_config_cache = path.join(this.dataDir, 'npm-cache');
        }
      }
      env.TMPDIR = path.join(this.dataDir, 'install-tmp');
      await fsp.mkdir(env.TMPDIR, { recursive: true, mode: 0o700 });
    }
    env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || '2';
    return { background: true, env };
  }

  async executeJob(jobId) {
    const job = await this.readJob(jobId).catch(() => null);
    if (!job) {
      return;
    }

    const runStep = async (stepName, command, args, options = {}) => {
      await this.markStep(jobId, stepName, 'running');
      try {
        await this.runLoggedCommand(jobId, stepName, command, args, options);
        await this.markStep(jobId, stepName, 'completed');
      } catch (error) {
        await this.appendJobLog(jobId, `[${new Date().toISOString()}] [${stepName}] FAILED: ${error.message}\n`);
        await this.markStep(jobId, stepName, 'failed', error.message);
        throw error;
      }
    };

    const runCustomStep = async (stepName, operation) => {
      await this.markStep(jobId, stepName, 'running');
      try {
        await operation();
        await this.markStep(jobId, stepName, 'completed');
      } catch (error) {
        await this.appendJobLog(jobId, `[${new Date().toISOString()}] [${stepName}] FAILED: ${error.message}\n`);
        await this.markStep(jobId, stepName, 'failed', error.message);
        throw error;
      }
    };

    const runNpmStep = async (stepName, npmArgs, options = {}) => {
      await runStep(stepName, 'node', ['scripts/run-with-modern-node.js', 'npm', ...npmArgs], options);
    };

    try {
      await runCustomStep('Ensure client dist permissions', async () => {
        await this.ensureWritableClientDist({ jobId });
      });

      await runCustomStep('Normalize client dist artifacts', async () => {
        await this.cleanupClientDistArtifacts({ jobId });
      });

      let prePullRepoStatus = await this.getRepoStatus();
      const shouldAutoRecoverDirtyRepo = Boolean(job.options?.autoRecoverDirtyRepo) && !Boolean(job.options?.allowDirty);
      if (shouldAutoRecoverDirtyRepo) {
        const blockingPrePullEntries = this.getBlockingDirtyEntries(prePullRepoStatus);
        if (blockingPrePullEntries.length > 0) {
          await runCustomStep('Auto-stash local changes', async () => {
            await this.autoStashDirtyChanges({
              jobId,
              repoStatus: prePullRepoStatus
            });
          });
          prePullRepoStatus = await this.getRepoStatus();
        }
      }

      const skipPullForDirtyRepo = Boolean(job.options?.allowDirty) && Boolean(prePullRepoStatus?.dirty);

      await runStep('Fetch latest refs', 'git', this.getSafeGitArgs(['fetch', '--all', '--prune']));

      if (skipPullForDirtyRepo) {
        await runCustomStep('Pull latest changes', async () => {
          const postFetchRepoStatus = await this.getRepoStatus().catch(() => null);
          const behindCount = Number(postFetchRepoStatus?.behind ?? prePullRepoStatus?.behind ?? 0);
          const dirtyEntries = Array.isArray(postFetchRepoStatus?.dirtyEntries)
            ? postFetchRepoStatus.dirtyEntries
            : (Array.isArray(prePullRepoStatus?.dirtyEntries) ? prePullRepoStatus.dirtyEntries : []);
          const dirtyCount = dirtyEntries.length;
          if (behindCount > 0) {
            const upstream = postFetchRepoStatus?.upstream || prePullRepoStatus?.upstream || 'upstream';
            const plural = behindCount === 1 ? 'commit' : 'commits';
            const dirtyPlural = dirtyCount === 1 ? 'entry' : 'entries';
            const error = new Error(
              `Repository is ${behindCount} ${plural} behind ${upstream} after fetching, but git pull was skipped because allowDirty=true and the repository has local changes (${dirtyCount} dirty ${dirtyPlural}). Refusing to deploy a stale checkout. Clear or stash local changes, or rerun without allowDirty so auto-recovery can stash them before pulling.`
            );
            error.code = 'REPO_BEHIND_AFTER_FETCH_DIRTY';
            error.repoStatus = postFetchRepoStatus || prePullRepoStatus || null;
            throw error;
          }
          const dirtyCountLabel = Number.isFinite(dirtyCount)
            ? dirtyCount
            : 0;
          const note = [
            'Skipping git pull because allowDirty=true and repository has local changes.',
            `Dirty entries: ${dirtyCountLabel}.`,
            'Remote is not ahead; deploying current local checkout.'
          ].join(' ');
          await this.appendJobLog(jobId, `[${new Date().toISOString()}] [Pull latest changes] ${note}\n`);
        });
      } else {
        await runStep('Pull latest changes', 'git', this.getSafeGitArgs(['pull', '--ff-only']));
      }

      if (job.options.installDependencies) {
        await runCustomStep('Ensure dependency permissions', async () => {
          await this.ensureWritableDependencyArtifacts({ jobId });
        });
        const installOptions = await this.getDependencyInstallOptions();
        await runNpmStep('Install root dependencies', ['ci', '--include=dev', '--no-audit', '--no-fund'], installOptions);
        await runNpmStep('Install server dependencies', ['ci', '--include=dev', '--include=optional', '--no-audit', '--no-fund', '--prefix', 'server'], installOptions);
        await runNpmStep('Install client dependencies', ['ci', '--include=dev', '--no-audit', '--no-fund', '--prefix', 'client'], installOptions);
        await runNpmStep('Install broker dependencies', ['ci', '--include=dev', '--no-audit', '--no-fund', '--prefix', 'broker'], installOptions);
        await runCustomStep('Ensure wake-word Python dependencies', async () => {
          await this.ensureWakeWordPythonDependencies(jobId);
        });
      }

      await runNpmStep('Ensure server native modules', ['run', 'ensure:native', '--prefix', 'server'], { background: true });

      if (job.options.runClientLint) {
        await runNpmStep('Run client lint', ['run', 'lint', '--prefix', 'client', '--', '--max-warnings=0']);
      }

      await runNpmStep('Build client', ['run', 'build', '--prefix', 'client'], {
        background: true, env: { HOMEBRAIN_PLATFORM_CLIENT_BUILD: '1' }
      });

      if (job.options.runServerTests) {
        await runNpmStep('Run server tests', ['run', 'test:hub', '--prefix', 'server'], { background: true });
      }

      await runCustomStep('Bootstrap reverse proxy state', async () => {
        const bootstrapSummary = await reverseProxyService.ensureBootstrapState({
          actor: `platform-deploy:${job.actor || 'unknown'}`,
          seedDefaultRoutes: true,
          validateExistingRoutes: true
        });

        await this.appendJobLog(
          jobId,
          `[${new Date().toISOString()}] [Bootstrap reverse proxy state] `
          + `settingsUpdated=${bootstrapSummary.settingsUpdated.join(',') || 'none'} `
          + `createdRoutes=${bootstrapSummary.createdRoutes.join(',') || 'none'} `
          + `revalidatedRoutes=${bootstrapSummary.revalidatedRoutes.join(',') || 'none'}\n`
        );
      });

      await runCustomStep('Bootstrap platform service routes', async () => {
        const routeSummary = await platformManagedService.ensureManagedRoutes({
          actor: `platform-deploy:${job.actor || 'unknown'}`
        });

        await this.appendJobLog(
          jobId,
          `[${new Date().toISOString()}] [Bootstrap platform service routes] `
          + `createdRoutes=${routeSummary.created.join(',') || 'none'} `
          + `updatedRoutes=${routeSummary.updated.join(',') || 'none'} `
          + `skipped=${routeSummary.skipped.map((entry) => `${entry.serviceId}:${entry.reason}`).join(',') || 'none'}\n`
        );
      });

      await runStep(
        'Apply reverse proxy config',
        'node',
        [
          'server/scripts/bootstrapReverseProxyState.js',
          '--actor',
          `platform-deploy:${job.actor || 'unknown'}`,
          '--apply-if-changed'
        ]
      );

      await runCustomStep('Bootstrap identity state', async () => {
        const bootstrapSummary = await oidcService.ensureBootstrapState({
          actor: `platform-deploy:${job.actor || 'unknown'}`
        });

        await this.appendJobLog(
          jobId,
          `[${new Date().toISOString()}] [Bootstrap identity state] `
          + `settingsUpdated=${bootstrapSummary.settingsUpdated.join(',') || 'none'} `
          + `createdClients=${bootstrapSummary.createdClients.join(',') || 'none'} `
          + `updatedClients=${bootstrapSummary.updatedClients.join(',') || 'none'}\n`
        );
      });

      await runCustomStep('Bootstrap default admin state', async () => {
        const bootstrapSummary = await adminBootstrapService.ensureBootstrapState({
          actor: `platform-deploy:${job.actor || 'unknown'}`
        });

        await this.appendJobLog(
          jobId,
          `[${new Date().toISOString()}] [Bootstrap default admin state] `
          + `email=${bootstrapSummary.email || 'none'} `
          + `created=${bootstrapSummary.created ? 'yes' : 'no'} `
          + `updated=${bootstrapSummary.updated ? 'yes' : 'no'} `
          + `skipped=${bootstrapSummary.skipped ? 'yes' : 'no'} `
          + `reason=${bootstrapSummary.reason || 'none'} `
          + `changes=${bootstrapSummary.changes.join(',') || 'none'}\n`
        );
      });

      await runCustomStep('Install service helpers', async () => {
        await this.installServiceHelpers(jobId);
      });

      await runCustomStep('Provision platform services', async () => {
        await this.provisionPlatformServices(jobId);
      });

      // Do not clean client/dist after build.
      // This server serves client/dist directly at runtime, so post-build cleanup would
      // revert freshly built assets and can leave the UI running stale code.

      const repoAfter = await this.getRepoStatus();

      if (job.options.restartServices) {
        await this.markStep(jobId, 'Restart services', 'running');
        await this.appendJobLog(
          jobId,
          `[${new Date().toISOString()}] [Restart services] Waiting for the new backend process to boot and confirm commit ${repoAfter?.shortCommit || 'unknown'}\n`
        );
        await this.updateJob(jobId, {
          repoAfter,
          error: null
        });
        await this.triggerServiceRestart(jobId, {
          actor: job.actor || 'unknown',
          source: 'deploy',
          repoStatus: repoAfter
        });
        return;
      }

      await this.finalizeJobSuccess(jobId, { job, repoAfter });
    } catch (error) {
      await this.finalizeJobFailure(jobId, error.message || 'Deployment failed', { job });
    }
  }

  getWakeWordPythonExecutable() {
    const posixPath = path.join(this.projectRoot, 'server', '.wakeword-venv', 'bin', 'python');
    if (fs.existsSync(posixPath)) {
      return posixPath;
    }

    const windowsPath = path.join(this.projectRoot, 'server', '.wakeword-venv', 'Scripts', 'python.exe');
    return fs.existsSync(windowsPath) ? windowsPath : null;
  }

  getWakeWordInstallerPath() {
    return path.join(this.projectRoot, 'server', 'scripts', 'install-openwakeword-deps.sh');
  }

  async getWakeWordMissingPythonModules() {
    const pythonExecutable = this.getWakeWordPythonExecutable();
    if (!pythonExecutable) {
      return {
        pythonExecutable: null,
        missing: [...WAKEWORD_REQUIRED_PYTHON_MODULES],
        reason: 'missing-python'
      };
    }

    const checkScript = [
      'import importlib.util, json',
      `required = ${JSON.stringify(WAKEWORD_REQUIRED_PYTHON_MODULES)}`,
      'print(json.dumps([name for name in required if importlib.util.find_spec(name) is None]))'
    ].join('\n');
    const result = await this.runCommand(pythonExecutable, ['-c', checkScript]);

    try {
      const missing = JSON.parse(result.stdout || '[]');
      return {
        pythonExecutable,
        missing: Array.isArray(missing) ? missing : []
      };
    } catch (error) {
      throw new Error(`Unable to parse wake-word dependency check output: ${result.stdout || '(empty)'}`);
    }
  }

  async ensureWakeWordPythonDependencies(jobId) {
    const stepName = 'Ensure wake-word Python dependencies';
    const installerPath = this.getWakeWordInstallerPath();
    if (!fs.existsSync(installerPath)) {
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [${stepName}] Skipped because server/scripts/install-openwakeword-deps.sh is missing.\n`
      );
      return { skipped: true, reason: 'missing-installer' };
    }

    const before = await this.getWakeWordMissingPythonModules();
    if (before.missing.length === 0) {
      await this.appendJobLog(
        jobId,
        `[${new Date().toISOString()}] [${stepName}] Wake-word Python modules are present.\n`
      );
      return { skipped: true, reason: 'already-satisfied' };
    }

    await this.appendJobLog(
      jobId,
      `[${new Date().toISOString()}] [${stepName}] Missing module(s): ${before.missing.join(', ')}. Running wake-word dependency installer.\n`
    );
    await this.runLoggedCommand(jobId, stepName, 'bash', [installerPath], {
      cwd: path.join(this.projectRoot, 'server'),
      env: { PYTHON_BIN: 'python3' }
    });

    const after = await this.getWakeWordMissingPythonModules();
    if (after.missing.length > 0) {
      throw new Error(`Wake-word Python dependency install completed but module(s) are still missing: ${after.missing.join(', ')}`);
    }

    return {
      skipped: false,
      installed: true,
      pythonExecutable: after.pythonExecutable
    };
  }

  async installServiceHelpers(jobId) {
    if (isHardenedService()) await requestHostControl('probe');
    await this.appendJobLog(jobId, 'Administrator-owned service configuration retained; helper installation requires SSH administration.\n');
    return { skipped: true, reason: 'administrator-managed' };
  }

  async provisionPlatformServices(jobId) {
    await this.appendJobLog(jobId, 'Host packages remain administrator-managed; application deployment does not provision privileged services.\n');
    return { skipped: true, reason: 'administrator-managed' };
  }

}

module.exports = new PlatformDeployService();
module.exports.PlatformDeployService = PlatformDeployService;
module.exports._test = {
  appendBoundedOutput,
  normalizeDeployJobId,
  normalizeProcessInvocation
};
