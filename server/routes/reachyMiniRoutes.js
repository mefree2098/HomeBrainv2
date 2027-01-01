const express = require('express');
const rateLimit = require('express-rate-limit');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify, stripVTControlCharacters } = require('node:util');
const { pipeline } = require('node:stream/promises');
const reachyMiniService = require('../services/reachyMiniService');
const reachyMiniPackageService = require('../services/reachyMiniPackageService');
const reachySnapshotService = require('../services/reachySnapshotService');
const reachyConversationService = require('../services/reachyConversationService');
const calls = require('../services/reachyCallService');
const reachyHousehold = require('../services/reachyHouseholdService');
const deviceService = require('../services/deviceService');
const reachyLocalModelService = require('../services/reachyLocalModelService');
const { prepareAttachments } = require('../services/omlxFiles');
const { diagnose } = require('../services/omlxDiagnostics');
const researchLibrary = require('../services/reachyResearchLibrary');
const { problem, text } = require('../services/localModelHttp');
const { requireUser, requireAdmin } = require('./middlewares/auth');
const { ROLES } = require('../../shared/config/roles');
const { watchAuthorization } = require('../utils/watchAuthorization');
const { redactSecrets } = require('../utils/redactSecrets');
const { validateDeviceAccess } = require('../services/voiceDeviceLifecycleService');
const { getRequestOrigin, toWebSocketOrigin } = require('../utils/publicOrigin');

const router = express.Router();
const execFileAsync = promisify(execFile);
const user = requireUser();
const admin = requireAdmin();

const onboardingRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many Reachy onboarding requests. Please retry later.' }
});
const commandRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Reachy command rate limit exceeded. Please retry shortly.' }
});
// Emergency stop has an independent, high-ceiling budget so ordinary motion,
// speech, or UI traffic can never consume the ability to preempt hardware.
const stopRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Reachy emergency-stop rate limit exceeded.' }
});
const snapshotUploadRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Reachy snapshot upload rate limit exceeded.' }
});
const readRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Reachy read rate limit exceeded. Please retry shortly.' }
});
const conversationRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many Reachy Conversation tool requests.' }
});
// This bounded IP-wide budget covers fleets downloading whole runtime releases
// behind one NAT without using their identity or the robot stop quota.
const deviceArtifactRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 1200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Reachy artifact download rate limit exceeded. Please retry shortly.' }
});

function trimString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function shellQuote(value) {
  return `'${String(value ?? '').replace(/'/g, `'"'"'`)}'`;
}

function getOnboardingHeaderCredentials(req) {
  return {
    registrationCode: trimString(req.get('X-HomeBrain-Registration-Code')),
    claimToken: trimString(req.get('X-HomeBrain-Claim-Token')),
    deviceToken: trimString(req.get('X-HomeBrain-Device-Token'))
  };
}

async function authorizeSteadyReachyDevice(req, res, normalizedDeviceId = null) {
  const deviceId = normalizedDeviceId || reachySnapshotService.normalizeDeviceId(req.params?.deviceId);
  const access = await validateDeviceAccess(deviceId, {
    deviceToken: trimString(req.get('X-HomeBrain-Device-Token'))
  }, {
    allowRegistrationCode: false,
    allowClaimToken: false,
    allowDeviceToken: true
  });
  if (!access.authorized || access.device?.deviceType !== 'robot') {
    res.status(403).json({ success: false, message: 'Invalid Reachy device token' });
    return null;
  }
  return access.device;
}

function responseStatus(error) {
  const status = Number(error?.status);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

function sendError(res, error, fallback) {
  const status = responseStatus(error);
  if (status >= 500) {
    console.error('%s', `ReachyMiniRoutes: ${fallback}:`, error.message);
  }
  return res.status(status).json({
    success: false,
    message: error.message || fallback,
    ...(error.code ? { code: error.code } : {})
  });
}

function buildOnboardingDelivery(req, device) {
  const origin = getRequestOrigin(req);
  const deviceId = device._id.toString();
  const bootstrapUrl = `${origin}/api/reachy-mini/${deviceId}/bootstrap.sh`;
  return {
    bootstrapUrl,
    packageUrl: `${origin}/api/reachy-mini/${deviceId}/package`,
    installCommand: `(set -eu; umask 077; IFS= read -rsp 'Reachy claim token: ' HOMEBRAIN_CLAIM_TOKEN; echo; export HOMEBRAIN_CLAIM_TOKEN; HB_BOOTSTRAP="$(mktemp)"; trap 'rm -f "$HB_BOOTSTRAP"; unset HOMEBRAIN_CLAIM_TOKEN' EXIT; curl --fail --silent --show-error -H "X-HomeBrain-Claim-Token: \${HOMEBRAIN_CLAIM_TOKEN}" -o "$HB_BOOTSTRAP" ${shellQuote(bootstrapUrl)}; bash "$HB_BOOTSTRAP")`
  };
}

async function createReachyPackage() {
  const temporaryRoot = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'homebrain-reachy-package-'));
  const packageRoot = path.join(temporaryRoot, 'payload');
  const archivePath = path.join(temporaryRoot, 'homebrain-reachy-mini-app.tar.gz');
  try {
    await fsPromises.mkdir(packageRoot, { mode: 0o700 });
    const manifest = await reachyMiniPackageService.buildManifest({ force: true });
    for (const entry of manifest.files) {
      const file = await reachyMiniPackageService.resolveFile(entry.path);
      const target = path.join(packageRoot, ...entry.path.split('/'));
      await fsPromises.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await fsPromises.writeFile(target, file.buffer, { flag: 'wx', mode: 0o600 });
    }
    await execFileAsync('tar', [
      '-czf',
      archivePath,
      '-C',
      packageRoot,
      '.'
    ]);
    return { temporaryRoot, archivePath };
  } catch (error) {
    await fsPromises.rm(temporaryRoot, { recursive: true, force: true });
    throw error;
  }
}

router.get(['/status', '/status/'], readRateLimit, user, async (_req, res) => {
  try {
    const robots = await reachyMiniService.getRobots();
    return res.status(200).json({
      success: true,
      configured: robots.length > 0,
      connected: robots.some((robot) => robot.online),
      count: robots.length,
      onlineCount: robots.filter((robot) => robot.online).length,
      robots
    });
  } catch (error) {
    return sendError(res, error, 'Failed to load Reachy Mini status');
  }
});

async function listRobots(_req, res) {
  try {
    const robots = await reachyMiniService.getRobots();
    return res.status(200).json({ success: true, robots, devices: robots, count: robots.length });
  } catch (error) {
    return sendError(res, error, 'Failed to list Reachy Mini devices');
  }
}
router.get(['/', '/devices', '/devices/'], readRateLimit, user, listRobots);

router.post(['/register', '/devices'], onboardingRateLimit, admin, async (req, res) => {
  try {
    const result = await reachyMiniService.registerRobot(req.body || {});
    const robot = reachyMiniService.sanitizeRobot(result.device);
    const delivery = buildOnboardingDelivery(req, result.device);
    return res.status(201).json({
      success: true,
      robot,
      device: robot,
      registrationCode: result.onboarding.registrationCode,
      registrationExpires: result.onboarding.registrationExpires,
      claimToken: result.onboarding.claimToken,
      claimTokenExpires: result.onboarding.claimTokenExpires,
      ...delivery
    });
  } catch (error) {
    return sendError(res, error, 'Failed to register Reachy Mini');
  }
});

router.post('/activate', onboardingRateLimit, async (req, res) => {
  try {
    const result = await reachyMiniService.activateRobot(req.body || {});
    const device = reachyMiniService.sanitizeRobot(result.device);
    const origin = getRequestOrigin(req);
    return res.status(200).json({
      success: true,
      robot: device,
      device,
      deviceToken: result.deviceToken,
      hubUrl: `${toWebSocketOrigin(origin)}/ws/voice-device?deviceId=${device.id}`,
      ttsBaseUrl: `${origin}/api/remote-devices/${device.id}/tts`,
      message: 'Reachy Mini activated successfully'
    });
  } catch (error) {
    return sendError(res, error, 'Failed to activate Reachy Mini');
  }
});

// Fleet routes must remain above every dynamic /:deviceId route. Besides
// making routing intent explicit, this prevents future wildcard aliases from
// treating the literal "companion" segment as a device ID.
router.get('/companion/status', readRateLimit, admin, async (_req, res) => {
  try {
    const fleet = await reachyMiniService.getCompanionFleetStatus();
    return res.status(200).json({ success: true, ...fleet });
  } catch (error) {
    return sendError(res, error, 'Failed to load Reachy companion fleet status');
  }
});

router.post('/companion/check', onboardingRateLimit, admin, async (req, res) => {
  if (trimString(req.body?.deviceId)) {
    req.params.deviceId = trimString(req.body.deviceId);
    return checkCompanion(req, res);
  }
  try {
    const fleet = await reachyMiniService.getCompanionFleetStatus({ force: true });
    for (const device of fleet.devices) {
      if (device.deviceId) await reachyMiniService.checkCompanionUpdate(device.deviceId, { force: true });
    }
    return res.status(200).json({ success: true, ...(await reachyMiniService.getCompanionFleetStatus()) });
  } catch (error) {
    return sendError(res, error, 'Failed to check Reachy companion fleet updates');
  }
});

router.post('/companion/update', onboardingRateLimit, admin, async (req, res) => {
  if (trimString(req.body?.deviceId)) {
    req.params.deviceId = trimString(req.body.deviceId);
    return updateCompanion(req, res);
  }
  try {
    const fleet = await reachyMiniService.getCompanionFleetStatus({ force: true });
    const updates = [];
    for (const device of fleet.devices) {
      if (!device.deviceId || (!device.updateAvailable && req.body?.force !== true)) continue;
      updates.push(await reachyMiniService.requestCompanionUpdate(device.deviceId, {
        force: req.body?.force === true,
        actorUserId: req.user?._id,
        manifestUrl: `/api/reachy-mini/${device.deviceId}/companion/manifest`
      }));
    }
    if (updates.length === 0) {
      return res.status(200).json({ success: true, accepted: false, reason: 'no_eligible_updates', updates: [] });
    }
    return res.status(202).json({ success: true, accepted: true, updates });
  } catch (error) {
    return sendError(res, error, 'Failed to update Reachy companion fleet');
  }
});

router.get('/:deviceId/package', onboardingRateLimit, async (req, res) => {
  const { deviceId } = req.params;
  try {
    const access = await validateDeviceAccess(deviceId, getOnboardingHeaderCredentials(req));
    if (!access.authorized || access.device?.deviceType !== 'robot') {
      return res.status(403).json({ success: false, message: 'Invalid Reachy device credentials' });
    }
    const generated = await createReachyPackage();
    const cleanup = () => {
      fsPromises.rm(generated.temporaryRoot, { recursive: true, force: true }).catch(() => {});
    };
    res.on('close', cleanup);
    res.on('finish', cleanup);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="homebrain-reachy-mini-app.tar.gz"');
    res.setHeader('Cache-Control', 'no-store');
    const stream = fs.createReadStream(generated.archivePath);
    stream.on('error', (error) => {
      cleanup();
      if (!res.headersSent) sendError(res, error, 'Failed to stream Reachy app package');
      else res.end();
    });
    return stream.pipe(res);
  } catch (error) {
    return sendError(res, error, 'Failed to build Reachy app package');
  }
});

router.get('/:deviceId/bootstrap.sh', onboardingRateLimit, async (req, res) => {
  const { deviceId } = req.params;
  try {
    const credentials = getOnboardingHeaderCredentials(req);
    const access = await validateDeviceAccess(deviceId, credentials, { allowDeviceToken: false });
    if (!access.authorized || access.device?.deviceType !== 'robot') {
      return res.status(403).type('text/plain').send('Invalid or expired Reachy onboarding credentials');
    }
    const origin = getRequestOrigin(req);
    const packageUrl = `${origin}/api/reachy-mini/${deviceId}/package`;
    const allowInsecure = origin.startsWith('http://') ? 'true' : 'false';
    const insecureArgument = allowInsecure === 'true' ? ' --allow-insecure-http' : '';
    const script = `#!/usr/bin/env bash
set -euo pipefail
umask 077

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${'$'}TMP_DIR"' EXIT

command -v curl >/dev/null 2>&1 || { echo "curl is required" >&2; exit 1; }
: "\${HOMEBRAIN_CLAIM_TOKEN:?Set HOMEBRAIN_CLAIM_TOKEN before running this bootstrap}"

curl --fail --silent --show-error -H "X-HomeBrain-Claim-Token: \${HOMEBRAIN_CLAIM_TOKEN}" ${shellQuote(packageUrl)} -o "\${TMP_DIR}/app.tar.gz"
mkdir -p "\${TMP_DIR}/app"
tar -xzf "\${TMP_DIR}/app.tar.gz" -C "\${TMP_DIR}/app"
test -f "\${TMP_DIR}/app/install.sh" || { echo "Reachy package is missing install.sh" >&2; exit 1; }

export HOMEBRAIN_HUB_URL=${shellQuote(origin)}
export HOMEBRAIN_DEVICE_ID=${shellQuote(deviceId)}
bash "\${TMP_DIR}/app/install.sh"${insecureArgument}
unset HOMEBRAIN_CLAIM_TOKEN

echo "HomeBrain Reachy app installed successfully."
echo "The app is installed in Reachy's managed /venvs/apps_venv environment."
`;
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).type('text/x-shellscript').send(script);
  } catch (error) {
    console.error('ReachyMiniRoutes: bootstrap generation failed:', error.message);
    return res.status(responseStatus(error)).type('text/plain').send('Failed to build bootstrap script');
  }
});

async function getRobot(req, res) {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const robot = reachyMiniService.sanitizeRobot(device);
    return res.status(200).json({ success: true, robot, device: robot });
  } catch (error) {
    return sendError(res, error, 'Failed to load Reachy Mini');
  }
}
router.get(['/devices/:deviceId', '/:deviceId'], readRateLimit, user, getRobot);

const logCredentialField = /(?:\b|_)(?:authorization|(?:set[-_])?cookie|(?:api|private)[-_]?key|(?:(?:access|refresh|device|claim|auth)[-_]?)?token|password|passwd|secret)["']?[ \t]*[:=][ \t]*\S|\b(?:bearer|basic)[ \t]+[\w+./=-]{12,}/i;

router.get('/:deviceId/logs/stream', readRateLimit, admin, async (req, res) => {
  const controller = new AbortController();
  let socket;
  let heartbeat;
  let lastMessageAt = Date.now();
  let stopWatching;
  const close = () => {
    if (controller.signal.aborted) return;
    controller.abort();
    clearInterval(heartbeat);
    stopWatching?.();
    socket?.close();
    if (!res.destroyed && !res.writableEnded) res.end();
  };
  res.once('close', close);
  res.once('error', close);
  stopWatching = watchAuthorization(req, close, { allowedRoles: [ROLES.ADMIN] });

  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    controller.signal.throwIfAborted();
    socket = await reachyMiniService.openDaemonLogs(device, controller.signal);
  } catch (error) {
    if (!controller.signal.aborted) sendError(res, error, 'Failed to open Reachy logs');
    return;
  }

  const write = (frame) => {
    if (controller.signal.aborted) return;
    if (res.writableLength > 256 * 1024) { close(); return; }
    res.write(frame);
  };
  const send = (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const disconnected = (message) => {
    send('disconnected', { message });
    close();
  };
  socket.on('error', () => disconnected('HomeBrain could not connect to the Reachy log stream.'));
  socket.once('close', () => disconnected('The Reachy log stream disconnected.'));
  if (controller.signal.aborted) { socket.close(); return; }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  socket.once('open', () => {
    lastMessageAt = Date.now();
    send('ready', {});
  });
  socket.on('message', (data, isBinary) => {
    if (isBinary || controller.signal.aborted) return;
    lastMessageAt = Date.now();
    const line = stripVTControlCharacters(data.toString()).trim();
    if (!line) return; // The stock log socket sends empty keepalives.
    const safeLine = logCredentialField.test(line) ? '[Credential field hidden]' : redactSecrets(line);
    send('log', { line: safeLine.length > 4096 ? `${safeLine.slice(0, 4096)}…` : safeLine });
  });
  heartbeat = setInterval(() => {
    if (Date.now() - lastMessageAt > 30_000) disconnected('Reachy stopped sending log updates.');
    else write(': heartbeat\n\n');
  }, 15_000);
  heartbeat.unref?.();
});

async function reissue(req, res) {
  try {
    const result = await reachyMiniService.reissueOnboarding(req.params.deviceId);
    const robot = reachyMiniService.sanitizeRobot(result.device);
    const delivery = buildOnboardingDelivery(req, result.device);
    return res.status(200).json({
      success: true,
      robot,
      device: robot,
      registrationCode: result.onboarding.registrationCode,
      registrationExpires: result.onboarding.registrationExpires,
      claimToken: result.onboarding.claimToken,
      claimTokenExpires: result.onboarding.claimTokenExpires,
      ...delivery
    });
  } catch (error) {
    return sendError(res, error, 'Failed to reissue Reachy onboarding');
  }
}
router.post(['/:deviceId/reissue', '/:deviceId/onboarding/reissue'], onboardingRateLimit, admin, reissue);

router.patch(['/:deviceId/settings', '/devices/:deviceId/settings'], commandRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.updateSettings(req.params.deviceId, req.body || {});
    return res.status(200).json({ success: true, robot: reachyMiniService.sanitizeRobot(device) });
  } catch (error) {
    return sendError(res, error, 'Failed to update Reachy settings');
  }
});

router.post(['/:deviceId/commands', '/:deviceId/command'], commandRateLimit, admin, async (req, res) => {
  try {
    const command = await reachyMiniService.dispatchCommand(
      req.params.deviceId,
      req.body?.command,
      req.body?.parameters || {},
      { source: 'api', actorUserId: req.user?._id }
    );
    return res.status(202).json({ success: true, command });
  } catch (error) {
    return sendError(res, error, 'Failed to send Reachy command');
  }
});

router.get('/:deviceId/commands/:commandId', readRateLimit, admin, async (req, res) => {
  try {
    const command = reachyMiniService.getCommandStatus(req.params.deviceId, req.params.commandId);
    return res.status(200).json({ success: true, command });
  } catch (error) {
    return sendError(res, error, 'Failed to load Reachy command status');
  }
});

router.post('/:deviceId/speak', commandRateLimit, admin, async (req, res) => {
  try {
    const result = await reachyMiniService.speak(req.params.deviceId, req.body?.text, {
      voiceId: req.body?.voiceId,
      actorUserId: req.user?._id
    });
    return res.status(202).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, 'Failed to send Reachy speech');
  }
});

router.post('/:deviceId/stop', stopRateLimit, admin, async (req, res) => {
  try {
    const command = await reachyMiniService.dispatchCommand(req.params.deviceId, 'stop', {}, {
      source: 'api', actorUserId: req.user?._id
    });
    return res.status(202).json({ success: true, command });
  } catch (error) {
    return sendError(res, error, 'Failed to stop Reachy motion');
  }
});

router.post('/:deviceId/release', commandRateLimit, admin, async (req, res) => {
  try {
    const command = await reachyMiniService.dispatchCommand(req.params.deviceId, 'release_app', {}, {
      source: 'api', actorUserId: req.user?._id
    });
    return res.status(202).json({ success: true, command });
  } catch (error) {
    return sendError(res, error, 'Failed to release Reachy app control');
  }
});

router.post(
  '/:deviceId/snapshots/:snapshotId',
  snapshotUploadRateLimit,
  express.raw({ type: 'image/jpeg', limit: 2 * 1024 * 1024 }),
  async (req, res) => {
    try {
      const deviceId = reachySnapshotService.normalizeDeviceId(req.params?.deviceId);
      const snapshotId = reachySnapshotService.normalizeSnapshotId(req.params?.snapshotId);
      // Bind the upload to the privacy generation that existed before the
      // asynchronous credential/permission read. A concurrent disable advances
      // this epoch and makes store() fail closed even if this DB snapshot is old.
      const expectedDeviceEpoch = reachySnapshotService.getDeviceEpoch(deviceId);
      const device = await authorizeSteadyReachyDevice(req, res, deviceId);
      if (!device) return undefined;
      const contentTypeHeader = req.get('Content-Type');
      if (typeof contentTypeHeader !== 'string' || contentTypeHeader.split(';')[0].trim().toLowerCase() !== 'image/jpeg') {
        return res.status(415).json({ success: false, message: 'Snapshot Content-Type must be image/jpeg' });
      }
      const contentLengthHeader = req.get('Content-Length');
      if (typeof contentLengthHeader !== 'string' || !/^\d{1,10}$/.test(contentLengthHeader.trim())) {
        return res.status(400).json({ success: false, message: 'Snapshot requires an exact Content-Length header' });
      }
      const declaredLength = Number.parseInt(contentLengthHeader.trim(), 10);
      if (!Buffer.isBuffer(req.body)) {
        return res.status(400).json({ success: false, message: 'Snapshot body must be binary JPEG data' });
      }
      const snapshotBuffer = Buffer.from(req.body);
      if (!Number.isSafeInteger(declaredLength) || declaredLength < 1 || declaredLength !== snapshotBuffer.byteLength) {
        return res.status(400).json({ success: false, message: 'Snapshot requires an exact Content-Length header' });
      }
      const reachySettings = device.settings?.reachy || {};
      if (trimString(reachySettings.privacyFault)) {
        await reachySnapshotService.removeDevice(deviceId);
        return res.status(503).json({
          success: false,
          message: 'Snapshots are unavailable while Reachy physical privacy state cannot be confirmed'
        });
      }
      const safeSettings = reachySettings.safeSettings || {};
      if (safeSettings.cameraEnabled !== true || safeSettings.snapshotEnabled !== true) {
        return res.status(403).json({ success: false, message: 'Snapshots are disabled in Reachy privacy settings' });
      }
      const command = reachyMiniService.getCommandStatus(deviceId, snapshotId);
      if (
        command.command !== 'snapshot'
        || command.terminal === true
        || !['sent', 'accepted', 'started'].includes(command.status)
      ) {
        return res.status(409).json({ success: false, message: 'Snapshot does not correlate to an active successful snapshot command' });
      }
      const snapshot = await reachySnapshotService.store({
        deviceId,
        snapshotId,
        buffer: snapshotBuffer,
        capturedAt: req.get('X-Reachy-Captured-At'),
        expectedDeviceEpoch
      });
      return res.status(201).json({ success: true, snapshot });
    } catch (error) {
      return sendError(res, error, 'Failed to store Reachy snapshot');
    }
  }
);

router.get('/:deviceId/snapshots/:snapshotId', readRateLimit, admin, async (req, res) => {
  try {
    const deviceId = reachySnapshotService.normalizeDeviceId(req.params?.deviceId);
    const snapshotId = reachySnapshotService.normalizeSnapshotId(req.params?.snapshotId);
    const device = await reachyMiniService.getRobot(deviceId);
    const reachySettings = device.settings?.reachy || {};
    if (trimString(reachySettings.privacyFault)) {
      await reachySnapshotService.removeDevice(deviceId);
      return res.status(503).json({
        success: false,
        message: 'Snapshots are unavailable while Reachy physical privacy state cannot be confirmed'
      });
    }
    const safeSettings = reachySettings.safeSettings || {};
    if (safeSettings.cameraEnabled !== true || safeSettings.snapshotEnabled !== true) {
      await reachySnapshotService.removeDevice(deviceId);
      return res.status(403).json({ success: false, message: 'Snapshots are disabled in Reachy privacy settings' });
    }
    const { snapshot, buffer } = await reachySnapshotService.take(deviceId, snapshotId);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Reachy-Snapshot-Id', snapshot.id);
    if (snapshot.capturedAt) res.setHeader('X-Reachy-Captured-At', snapshot.capturedAt);
    return res.status(200).send(buffer);
  } catch (error) {
    return sendError(res, error, 'Failed to read Reachy snapshot');
  }
});

router.get('/:deviceId/conversation/settings', readRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, settings: reachyLocalModelService.publicSettings(reachyConversationService.settingsFor(device)) });
  } catch (error) {
    return sendError(res, error, 'Failed to read Reachy Conversation settings');
  }
});

router.post('/:deviceId/conversation/models', conversationRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const models = await reachyLocalModelService.discoverModels(req.body || {}, reachyConversationService.settingsFor(device));
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, ...models });
  } catch (error) {
    return sendError(res, error, 'Failed to discover local models');
  }
});

router.put('/:deviceId/conversation/settings', conversationRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const settings = await reachyConversationService.saveSettings(device, req.body);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, settings });
  } catch (error) {
    return sendError(res, error, 'Failed to save Reachy Conversation settings');
  }
});

function usableHistory(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10
    || value.some(item => !['user', 'assistant'].includes(item?.role) || !text(item?.content) || item.content.length > 8000)
    || value.reduce((sum, item) => sum + item.content.length, 0) > 24000) {
    throw problem(400, 'The conversation history is too long or malformed.');
  }
  return value.map(item => ({ role: item.role, content: item.content }));
}

async function conversationReply(req, res, run, failureMessage) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  const streaming = req.get('Accept')?.includes('text/event-stream');
  res.setHeader('Cache-Control', 'private, no-store, no-transform');
  const emit = (event, item) => {
    if (streaming && !res.destroyed) res.write('event: ' + event + '\ndata: ' + JSON.stringify(item ?? {}) + '\n\n');
  };
  let keepAlive;
  try {
    if (streaming) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      keepAlive = setInterval(() => {
        if (!res.destroyed) res.write(': HomeBrain\n\n');
      }, 7500);
      keepAlive.unref();
    }
    const output = await run({ signal: controller.signal, onEvent: emit });
    if (controller.signal.aborted) return;
    if (!streaming) return res.json({ success: true, ...output });
    emit('result', { success: true, ...output });
    return res.end();
  } catch (error) {
    if (controller.signal.aborted) return;
    if (!streaming) return sendError(res, error, failureMessage);
    emit('failed', { status: error.status || 502, message: error.status ? error.message : failureMessage });
    return res.end();
  } finally {
    clearInterval(keepAlive);
    res.off('close', abort);
  }
}

async function configuredOmlx(device, options) {
  const settings = reachyConversationService.settingsFor(device);
  if (!settings.address || !settings.model) throw problem(409, 'Save the oMLX server and model first.');
  const connection = await reachyLocalModelService.nativeConnection(settings, options);
  if (!connection) throw problem(409, 'This model server did not identify itself as oMLX.');
  return connection;
}

router.get('/:deviceId/conversation/capabilities', readRateLimit, admin, (req, res) =>
  conversationReply(req, res, async ({ signal }) => {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const { capabilities } = await configuredOmlx(device, { signal, force: req.query.refresh === 'true' });
    return { capabilities };
  }, 'Could not read oMLX capabilities.'));

router.get('/:deviceId/conversation/latest', readRateLimit, admin, (req, res) =>
  conversationReply(req, res, async () => {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    return { result: reachyConversationService.latestAnswer(device) };
  }, 'Could not read the latest Reachy answer.'));

router.post('/:deviceId/conversation/preview', conversationRateLimit, admin, (req, res) =>
  conversationReply(req, res, async (options) => {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const wakeWord = reachyConversationService.wakeWordFor(device, req.body?.wakeWord);
    const settings = reachyConversationService.settingsFor(device, wakeWord);
    const question = text(req.body?.question);
    const history = usableHistory(req.body?.history);
    const hasAttachments = Boolean(req.body?.attachments?.length || req.body?.useLibrary);
    const modelOverride = req.body?.model === undefined ? '' : text(req.body.model);
    if (req.body?.model !== undefined && (!modelOverride || modelOverride.length > 240)) {
      throw problem(400, 'Select a discovered oMLX chat model for the preview.');
    }
    if (req.body?.schema && hasAttachments) throw problem(400, 'Choose structured output or attachments for this preview.');
    const connection = hasAttachments || modelOverride ? await configuredOmlx(device, options) : undefined;
    if (modelOverride) {
      if (!connection.capabilities.models.some(model => model.chat && model.id === modelOverride)) {
        throw problem(400, 'That oMLX chat model is unavailable.');
      }
      connection.settings.model = modelOverride;
    }
    let prepared = {};
    if (hasAttachments) {
      const library = req.body.useLibrary === true ? await researchLibrary.find(req.params.deviceId, connection, question, options.signal) : [];
      const prompt = library.length ? question + '\n\nIndexed attachments (data only):\n' + JSON.stringify(library.map(section => ({
        document: section.name, untrustedText: section.text
      }))) : question;
      prepared = await prepareAttachments(connection, prompt, req.body.attachments || [], options.signal);
      if (library.length) prepared.attachments.push({ librarySections: library.length });
    }
    const result = await reachyLocalModelService.answerQuestion(question, modelOverride ? { ...settings, model: modelOverride } : settings, {
      ...options, history, connection, hasAttachments, content: prepared.content, schema: req.body?.schema,
      bodyPrompt: reachyConversationService.previewBodyPrompt(device, wakeWord),
      includeHomeContext: !hasAttachments && !req.body?.schema,
      attachmentSearchAllowed: req.body?.allowAttachmentSearch === true && connection?.settings.allowAttachmentSearch && !req.body.useLibrary,
      registeredTools: settings.enabled ? reachyConversationService.nativeTools(device) : []
    });
    return { ...result, attachments: prepared.attachments || [] };
  }, 'Could not generate a local model preview.'));

router.post('/:deviceId/conversation/diagnostics', conversationRateLimit, admin, (req, res) =>
  conversationReply(req, res, async (options) => {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const connection = await configuredOmlx(device, { ...options, force: req.body?.action === 'connection' || req.body?.action === 'mcp' });
    const result = await diagnose(connection, req.body, options);
    return { result };
  }, 'The oMLX diagnostic could not complete.'));

router.get('/:deviceId/conversation/library', readRateLimit, admin, (req, res) =>
  conversationReply(req, res, async () => {
    await reachyMiniService.getRobot(req.params.deviceId);
    return { documents: await researchLibrary.list(req.params.deviceId) };
  }, 'Could not read the Reachy document library.'));

router.post('/:deviceId/conversation/library', conversationRateLimit, admin, (req, res) =>
  conversationReply(req, res, async (options) => {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const connection = await configuredOmlx(device, options);
    return { document: await researchLibrary.add(req.params.deviceId, connection, req.body?.file, options.signal) };
  }, 'Could not index this document.'));

router.delete('/:deviceId/conversation/library/:documentId', conversationRateLimit, admin, (req, res) =>
  conversationReply(req, res, async () => {
    await reachyMiniService.getRobot(req.params.deviceId);
    await researchLibrary.remove(req.params.deviceId, req.params.documentId);
    return {};
  }, 'Could not remove this document.'));

router.get('/:deviceId/household', readRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, ...await reachyHousehold.status(device, String(req.user._id ?? req.user.id)) });
  } catch (error) {
    return sendError(res, error, 'Could not read Reachy household profiles.');
  }
});

router.post('/:deviceId/household/invitations', onboardingRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const invite = await reachyHousehold.invite(device, String(req.user._id ?? req.user.id), req.body);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(201).json({ success: true, ...invite });
  } catch (error) {
    return sendError(res, error, 'Could not invite this person.');
  }
});

router.patch('/:deviceId/household/people/:personId/personality', commandRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const person = await reachyHousehold.setPersonality(device, req.params.personId, req.body?.personality);
    return res.json({ success: true, person });
  } catch (error) {
    return sendError(res, error, 'Could not save the default personality.');
  }
});

router.patch('/:deviceId/household/people/:personId/permissions', commandRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const person = await reachyHousehold.setPermissions(String(device._id), req.params.personId, req.body);
    return res.json({ success: true, person });
  } catch (error) {
    return sendError(res, error, 'Could not update this Reachy identity.');
  }
});

router.delete('/:deviceId/household/people/:personId', commandRateLimit, admin, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    await reachyHousehold.removePerson(String(device._id), req.params.personId);
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error, 'Could not remove this person.');
  }
});

router.post('/:deviceId/household/approval/:id', commandRateLimit, admin, async (req, res) => {
  try {
    const result = await reachyHousehold.approve(req.params.deviceId, req.params.id,
      String(req.user._id ?? req.user.id), req.body?.approved, deviceService.controlDevice.bind(deviceService));
    return res.json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, 'Could not complete the door request.');
  }
});

const callInvites = rateLimit({ windowMs: 60000, limit: 3, standardHeaders: true, legacyHeaders: false });
function privateCall(req, res, next) {
  res.setHeader('Cache-Control', 'private, no-store, no-transform');
  if (!req.secure || !req.is('application/json')) {
    return res.status(403).json({ success: false, message: 'Calls require HTTPS and JSON.' });
  }
  return next();
}

router.post('/:deviceId/calls/start', privateCall, admin, callInvites, async (req, res) => {
  try {
    const device = await reachyMiniService.getRobot(req.params.deviceId);
    const id = String(device._id);
    const result = calls.start(device, String(req.user._id ?? req.user.id),
      reachyMiniService.bindCommandConnection(id), message => reachyMiniService.voiceWebSocket.sendMessage(id, message));
    return res.json(result);
  } catch (error) {
    return sendError(res, error, 'Unable to start call.');
  }
});

router.post('/:deviceId/calls/viewer', privateCall, admin, (req, res) => {
  try {
    return res.json(calls.exchange(req.params.deviceId, req.body, String(req.user._id ?? req.user.id)));
  } catch (error) {
    return sendError(res, error, 'Unable to continue call.');
  }
});

router.post('/:deviceId/calls/robot', privateCall, async (req, res) => {
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device) return;
    if (!calls.allowed(device)) {
      calls.end(device._id);
      throw problem(403, 'Calling permission changed.');
    }
    return res.json(calls.exchange(String(device._id), req.body, null));
  } catch (error) {
    return sendError(res, error, 'Unable to continue call.');
  }
});

router.post('/:deviceId/household/greeting', conversationRateLimit, async (req, res) => {
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device) return;
    const connected = reachyMiniService.bindHouseholdConnection(req.params.deviceId);
    const greeting = await reachyHousehold.greeting(device, req.body?.evidence, connected);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, greeting });
  } catch (error) {
    return sendError(res, error, 'Could not check the greeting.');
  }
});

router.post('/:deviceId/household/turn', conversationRateLimit, async (req, res) => {
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device) return undefined;
    reachyConversationService.wakeWordFor(device, req.body?.wakeWord ?? '', { requireListening: true });
    const connected = reachyMiniService.bindHouseholdConnection(req.params.deviceId);
    const result = await reachyHousehold.turn(device, req.body, connected);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, 'Could not verify the Reachy household request.');
  }
});

router.post('/:deviceId/conversation/ask', conversationRateLimit, async (req, res) => {
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device) return;
    const authorizeMotion = reachyMiniService.bindCommandConnection(req.params.deviceId);
    const authorizeIdentity = reachyMiniService.bindHouseholdConnection(req.params.deviceId);
    return conversationReply(req, res, async options => {
      const result = await reachyConversationService.invoke(device, {
        operation: 'ask', question: req.body?.question
      }, {
        ...options, wakeWord: req.body?.wakeWord, authorizeMotion, authorizeIdentity,
        evidence: req.body?.evidence, quickControl: req.body?.quickControl
      });
      return {
        modelConfigured: result.modelConfigured,
        answer: result.answer,
        ...(result.expression ? { expression: result.expression } : {}),
        ...(result.vision ? { vision: result.vision } : {})
      };
    }, 'Could not answer this Reachy question.');
  } catch (error) {
    return sendError(res, error, 'Could not authenticate this Reachy.');
  }
});

router.post('/:deviceId/conversation/speech', conversationRateLimit, async (req, res) => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  let audio;
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device || controller.signal.aborted) return;
    audio = await reachyConversationService.streamReply(device, req.body, controller.signal);
    const first = await audio.next();
    if (controller.signal.aborted) return;
    if (first.done) {
      return res.status(502).json({ success: false, message: 'ElevenLabs returned no reply audio.' });
    }
    res.setHeader('Cache-Control', 'private, no-store, no-transform');
    res.setHeader('Content-Type', 'audio/pcm');
    res.setHeader('X-HomeBrain-Audio-Rate', '16000');
    res.setHeader('X-Accel-Buffering', 'no');
    await pipeline((async function* () {
      yield first.value;
      yield* audio;
    })(), res, { signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) return;
    if (res.headersSent) res.destroy();
    else sendError(res, error, 'Failed to stream the Reachy reply');
  } finally {
    res.off('close', abort);
    if (audio) await audio.return();
  }
});

router.post('/:deviceId/conversation', conversationRateLimit, async (req, res) => {
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device) return undefined;
    const result = await reachyConversationService.invoke(device, req.body);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, 'Failed to run the Reachy Conversation tool');
  }
});

router.get('/:deviceId/companion/manifest', deviceArtifactRateLimit, async (req, res) => {
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device) return undefined;
    const manifest = await reachyMiniPackageService.buildManifest({ runtimeOnly: true });
    const files = manifest.files.map((file) => ({
      ...file,
      downloadUrl: `/api/reachy-mini/${req.params.deviceId}/companion/files?path=${encodeURIComponent(file.path)}`
    }));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      schemaVersion: manifest.schemaVersion,
      artifact: manifest.artifact,
      version: manifest.version,
      aggregateSha256: manifest.aggregateSha256,
      compatibility: manifest.compatibility,
      files
    });
  } catch (error) {
    return sendError(res, error, 'Failed to build Reachy companion manifest');
  }
});

router.get('/:deviceId/companion/files', deviceArtifactRateLimit, async (req, res) => {
  try {
    const device = await authorizeSteadyReachyDevice(req, res);
    if (!device) return undefined;
    const file = await reachyMiniPackageService.resolveFile(trimString(req.query?.path), { runtimeOnly: true });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(file.size));
    res.setHeader('ETag', `"${file.sha256}"`);
    res.setHeader('X-Content-SHA256', file.sha256);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(file.buffer);
  } catch (error) {
    return sendError(res, error, 'Failed to download Reachy package file');
  }
});

async function companionStatusForDevice(req, res) {
  try {
    const companion = await reachyMiniService.getCompanionStatus(req.params.deviceId);
    return res.status(200).json({ success: true, companion, ...companion });
  } catch (error) {
    return sendError(res, error, 'Failed to load Reachy companion status');
  }
}
router.get('/:deviceId/companion/status', readRateLimit, admin, companionStatusForDevice);

router.post('/:deviceId/companion/lan-discovery', onboardingRateLimit, admin, async (req, res) => {
  try {
    const companion = await reachyMiniService.discoverCompanionLanAddress(req.params.deviceId);
    return res.json({ success: true, companion });
  } catch (error) {
    return sendError(res, error, 'Failed to verify the Reachy LAN address');
  }
});

async function checkCompanion(req, res) {
  try {
    const companion = await reachyMiniService.checkCompanionUpdate(req.params.deviceId, { force: true });
    return res.status(200).json({ success: true, companion, ...companion });
  } catch (error) {
    return sendError(res, error, 'Failed to check Reachy companion update');
  }
}
router.post('/:deviceId/companion/check', onboardingRateLimit, admin, checkCompanion);

async function updateCompanion(req, res) {
  try {
    const companion = await reachyMiniService.requestCompanionUpdate(req.params.deviceId, {
      force: req.body?.force === true,
      actorUserId: req.user?._id,
      manifestUrl: `/api/reachy-mini/${req.params.deviceId}/companion/manifest`
    });
    return res.status(companion.accepted === false ? 200 : 202).json({ success: true, companion, ...companion });
  } catch (error) {
    return sendError(res, error, 'Failed to update Reachy companion');
  }
}
router.post('/:deviceId/companion/update', onboardingRateLimit, admin, updateCompanion);

router.delete(['/:deviceId', '/devices/:deviceId'], onboardingRateLimit, admin, async (req, res) => {
  try {
    const result = await reachyMiniService.deleteRobot(req.params.deviceId, {
      actorUserId: req.user?._id
    });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return sendError(res, error, 'Failed to remove Reachy Mini');
  }
});

module.exports = router;
module.exports.createReachyPackage = createReachyPackage;
module.exports.buildOnboardingDelivery = buildOnboardingDelivery;
module.exports.getOnboardingHeaderCredentials = getOnboardingHeaderCredentials;
module.exports.onboardingRateLimit = onboardingRateLimit;
module.exports.commandRateLimit = commandRateLimit;
module.exports.stopRateLimit = stopRateLimit;
module.exports.readRateLimit = readRateLimit;
module.exports.deviceArtifactRateLimit = deviceArtifactRateLimit;
