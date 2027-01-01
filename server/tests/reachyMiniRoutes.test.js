const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const express = require('express');
const jwt = require('jsonwebtoken');

const VoiceDevice = require('../models/VoiceDevice');
const UserService = require('../services/userService');
const router = require('../routes/reachyMiniRoutes');
const packageService = require('../services/reachyMiniPackageService');
const reachyMiniService = require('../services/reachyMiniService');
const reachyConversationService = require('../services/reachyConversationService');
const reachySnapshotService = require('../services/reachySnapshotService');
const { hashDeviceToken } = require('../services/voiceDeviceLifecycleService');
const {
  buildOnboardingDelivery,
  createReachyPackage,
  getOnboardingHeaderCredentials
} = router;

const DEVICE_ID = '507f1f77bcf86cd799439011';

test('Reachy daemon logs are admin-only, streamed live, and close with the viewer', async (t) => {
  const secret = crypto.randomBytes(32).toString('hex');
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const user = { _id: DEVICE_ID, role: 'user', isActive: true, platforms: { homebrain: true } };
  t.mock.method(UserService, 'get', async () => user);
  const device = { _id: DEVICE_ID, deviceType: 'robot' };
  const getRobot = t.mock.method(reachyMiniService, 'getRobot', async () => device);
  const socket = new EventEmitter();
  socket.close = () => socket.emit('close');
  const open = t.mock.method(reachyMiniService, 'openDaemonLogs', async () => {
    setImmediate(() => {
      socket.emit('open');
      socket.emit('message', Buffer.from(''), false);
      socket.emit('message', Buffer.from('Confirmed local wake phrase'), false);
      socket.emit('message', Buffer.from('deviceToken=example-pairing-secret'), false);
    });
    return socket;
  });
  const app = express();
  app.use(router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  const url = `http://127.0.0.1:${server.address().port}/${DEVICE_ID}/logs/stream`;
  assert.equal((await fetch(url)).status, 401);
  const token = jwt.sign({ sub: user._id }, secret, { expiresIn: '1h' });
  const headers = { Cookie: `hbAccessToken=${token}` };
  assert.equal((await fetch(url, { headers })).status, 403);
  assert.equal(open.mock.callCount(), 0);

  user.role = 'admin';
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(5_000) });
  assert.equal(response.headers.get('content-type'), 'text/event-stream');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(getRobot.mock.calls[0].arguments, [DEVICE_ID]);
  assert.equal(open.mock.calls[0].arguments[0], device);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let received = '';
  while (!received.includes('data: {"line":"[Credential field hidden]"}\n\n')) {
    const chunk = await reader.read();
    assert.equal(chunk.done, false);
    received += chunk.value;
  }
  assert.match(received, /event: ready/);
  assert.match(received, /event: log\ndata: \{"line":"Confirmed local wake phrase"\}/);
  assert.doesNotMatch(received, /example-pairing-secret/);
  assert.equal(received.match(/event: log/g).length, 2);
  socket.emit('message', Buffer.from('Playback started'), false);
  assert.match((await reader.read()).value, /Playback started/);

  const closed = once(socket, 'close', { signal: AbortSignal.timeout(5_000) });
  await reader.cancel();
  await closed;
});

test('paired robots receive streamed PCM replies and invalid tokens never reach ElevenLabs', async (t) => {
  const token = 'fixture-robot-token';
  const device = {
    _id: DEVICE_ID, deviceType: 'robot',
    settings: { registered: true, deviceTokenHash: hashDeviceToken(token) }
  };
  t.mock.method(VoiceDevice, 'findById', async () => device);
  const stream = t.mock.method(reachyConversationService, 'streamReply', async function* () {
    yield Buffer.from([1, 0]);
    yield Buffer.from([2, 0]);
  });
  const app = express();
  app.use(express.json(), router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/${DEVICE_ID}/conversation/speech`;
  const reply = credential => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-HomeBrain-Device-Token': credential },
    body: JSON.stringify({ text: 'That equals four.' })
  });
  const denied = await reply('invalid');
  assert.equal(denied.status, 403);
  await denied.json();
  assert.equal(stream.mock.callCount(), 0);
  const spoken = await reply(token);
  assert.equal(spoken.status, 200);
  assert.equal(spoken.headers.get('x-homebrain-audio-rate'), '16000');
  assert.deepEqual(Buffer.from(await spoken.arrayBuffer()), Buffer.from([1, 0, 2, 0]));
  assert.deepEqual(stream.mock.calls[0].arguments.slice(0, 2), [device, { text: 'That equals four.' }]);
});

function jpeg(width = 32, height = 16) {
  return Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x0c, 0x03,
    0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00,
    0x12, 0x34,
    0xff, 0xd9
  ]);
}

function fakeRequest(headers = {}, query = {}) {
  return {
    protocol: 'https',
    headers: { host: 'homebrain.test' },
    params: { deviceId: DEVICE_ID },
    query,
    body: {},
    get(name) {
      if (name.toLowerCase() === 'host') return 'homebrain.test';
      return headers[name.toLowerCase()];
    }
  };
}

function fakeResponse() {
  return {
    statusCode: 200,
    contentType: null,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    type(value) { this.contentType = value; return this; },
    setHeader(key, value) { this.headers[key] = value; },
    send(value) { this.body = value; return this; },
    json(value) { this.body = value; return this; }
  };
}

function routeHandler(routePath, method = 'get') {
  const layer = router.stack.find((candidate) => (
    candidate.route?.path === routePath && candidate.route.methods?.[method]
  ));
  assert.ok(layer, `route ${method.toUpperCase()} ${routePath} exists`);
  return layer.route.stack.at(-1).handle;
}

function routeMiddlewareOrder(routePath, method, middleware) {
  const layer = router.stack.find((candidate) => {
    const paths = Array.isArray(candidate.route?.path) ? candidate.route.path : [candidate.route?.path];
    return paths.includes(routePath) && candidate.route?.methods?.[method];
  });
  assert.ok(layer, `route ${method.toUpperCase()} ${routePath} exists`);
  return {
    middlewareIndex: layer.route.stack.findIndex((entry) => entry.handle === middleware),
    handlerIndex: layer.route.stack.length - 1
  };
}

function invokeRateLimiter(limiter, ip, params = {}) {
  return new Promise((resolve, reject) => {
    const req = {
      ip,
      params,
      headers: {},
      socket: { remoteAddress: ip },
      app: { get: () => false }
    };
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(key, value) { this.headers[key] = value; },
      status(code) { this.statusCode = code; return this; },
      send(body) { resolve({ limited: true, statusCode: this.statusCode, body }); },
      json(body) { resolve({ limited: true, statusCode: this.statusCode, body }); }
    };
    try {
      Promise.resolve(limiter(req, res, () => resolve({ limited: false, statusCode: res.statusCode })))
        .catch(reject);
    } catch (error) {
      reject(error);
    }
  });
}

test('onboarding delivery never embeds a claim token in URL, script, or command', () => {
  const delivery = buildOnboardingDelivery(fakeRequest(), { _id: DEVICE_ID });
  const serialized = JSON.stringify(delivery);
  assert.equal(serialized.includes('super-secret-claim'), false);
  assert.equal(delivery.bootstrapUrl.includes('?'), false);
  assert.equal(delivery.packageUrl.includes('?'), false);
  assert.match(delivery.installCommand, /read -rsp/);
  assert.match(delivery.installCommand, /X-HomeBrain-Claim-Token/);
  assert.match(delivery.installCommand, /-o "\$HB_BOOTSTRAP"/);
  assert.doesNotMatch(delivery.installCommand, /\|\s*bash/);
});

test('onboarding package credentials are header-only and ignore query secrets', () => {
  const credentials = getOnboardingHeaderCredentials(fakeRequest(
    { 'x-homebrain-claim-token': 'header-secret' },
    { claim: 'query-secret', claimToken: 'query-secret-2' }
  ));
  assert.deepEqual(credentials, {
    registrationCode: '',
    claimToken: 'header-secret',
    deviceToken: ''
  });
  assert.deepEqual(getOnboardingHeaderCredentials(fakeRequest({}, { claim: 'query-only' })), {
    registrationCode: '',
    claimToken: '',
    deviceToken: ''
  });
});

test('stock Conversation requires a paired robot token even when the tool is enabled', async (t) => {
  const token = 'test-reachy-token';
  const device = {
    _id: DEVICE_ID, deviceType: 'robot',
    settings: {
      registered: true,
      deviceTokenHash: hashDeviceToken(token),
      reachy: { conversation: { enabled: false } }
    }
  };
  t.mock.method(VoiceDevice, 'findById', async () => device);
  const handler = routeHandler('/:deviceId/conversation', 'post');

  const unauthorized = fakeResponse();
  await handler(fakeRequest({ 'x-homebrain-claim-token': 'wrong-credential' }), unauthorized);
  assert.equal(unauthorized.statusCode, 403);
  assert.match(unauthorized.body.message, /invalid reachy device token/i);

  const disabled = fakeResponse();
  await handler(fakeRequest({ 'x-homebrain-device-token': token }), disabled);
  assert.equal(disabled.statusCode, 403);
  assert.match(disabled.body.message, /disabled/i);
});

test('bootstrap route authorizes header claim and generated script retains no secret', async (t) => {
  const originalFindById = VoiceDevice.findById;
  t.after(() => { VoiceDevice.findById = originalFindById; });
  VoiceDevice.findById = async () => ({
    _id: DEVICE_ID,
    deviceType: 'robot',
    settings: {
      registered: false,
      claimToken: 'header-secret',
      claimTokenExpires: new Date(Date.now() + 60_000)
    }
  });
  const handler = routeHandler('/:deviceId/bootstrap.sh');
  const allowed = fakeResponse();
  await handler(fakeRequest({ 'x-homebrain-claim-token': 'header-secret' }), allowed);
  assert.equal(allowed.statusCode, 200);
  assert.match(allowed.body, /HOMEBRAIN_CLAIM_TOKEN:\?Set HOMEBRAIN_CLAIM_TOKEN/);
  assert.match(allowed.body, /X-HomeBrain-Claim-Token: \$\{HOMEBRAIN_CLAIM_TOKEN\}/);
  assert.equal(allowed.body.includes('header-secret'), false);
  assert.doesNotMatch(allowed.body, /\?claim=/);

  const rejected = fakeResponse();
  await handler(fakeRequest({}, { claim: 'header-secret' }), rejected);
  assert.equal(rejected.statusCode, 403);
});

test('delivered install command never runs bash when bootstrap download fails', async (t) => {
  const temporary = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'reachy-install-command-test-'));
  t.after(() => fsPromises.rm(temporary, { recursive: true, force: true }));
  const curlLog = path.join(temporary, 'curl-called');
  const bashLog = path.join(temporary, 'bash-called');
  const curlStub = path.join(temporary, 'curl');
  const bashStub = path.join(temporary, 'bash');
  await fsPromises.writeFile(curlStub, `#!/bin/sh\necho called > '${curlLog}'\nexit 22\n`, { mode: 0o700 });
  await fsPromises.writeFile(bashStub, `#!/bin/sh\necho called > '${bashLog}'\n`, { mode: 0o700 });
  const delivery = buildOnboardingDelivery(fakeRequest(), { _id: DEVICE_ID });
  const result = spawnSync('/bin/bash', [], {
    input: `${delivery.installCommand}\nentered-secret\n`,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${temporary}:${process.env.PATH}` }
  });
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(curlLog), true);
  assert.equal(fs.existsSync(bashLog), false);
});

test('bootstrap archive is built only from the verified package manifest', async (t) => {
  const generated = await createReachyPackage();
  t.after(() => fsPromises.rm(generated.temporaryRoot, { recursive: true, force: true }));
  const manifest = await packageService.buildManifest();
  const archived = execFileSync('tar', ['-tzf', generated.archivePath], { encoding: 'utf8' })
    .split(/\r?\n/)
    .map((entry) => entry.replace(/^\.\//, '').replace(/\/$/, ''))
    .filter(Boolean);
  const archivedFiles = archived.filter((entry) => !manifest.files.some((file) => file.path.startsWith(`${entry}/`)));
  for (const file of manifest.files) assert.equal(archived.includes(file.path), true, file.path);
  assert.equal(archived.some((entry) => /(?:\.ruff_cache|\.pytest_cache|__pycache__|tests|\.coverage|dist|build)/.test(entry)), false);
  assert.equal(archivedFiles.every((entry) => manifest.files.some((file) => file.path === entry)), true);
});

test('static companion fleet route is declared before dynamic device routes', () => {
  const fleetIndex = router.stack.findIndex((layer) => layer.route?.path === '/companion/status');
  const dynamicIndex = router.stack.findIndex((layer) => (
    Array.isArray(layer.route?.path) && layer.route.path.includes('/:deviceId')
  ));
  assert.ok(fleetIndex >= 0);
  assert.ok(dynamicIndex >= 0);
  assert.ok(fleetIndex < dynamicIndex);
});

test('every Reachy authorization and filesystem route applies its scoped limiter before work', () => {
  const expected = [
    ['/status', 'get', router.readRateLimit],
    ['/', 'get', router.readRateLimit],
    ['/companion/status', 'get', router.readRateLimit],
    ['/devices/:deviceId', 'get', router.readRateLimit],
    ['/:deviceId/settings', 'patch', router.commandRateLimit],
    ['/:deviceId/commands/:commandId', 'get', router.readRateLimit],
    ['/:deviceId/snapshots/:snapshotId', 'get', router.readRateLimit],
    ['/:deviceId/companion/manifest', 'get', router.deviceArtifactRateLimit],
    ['/:deviceId/companion/files', 'get', router.deviceArtifactRateLimit],
    ['/:deviceId/companion/status', 'get', router.readRateLimit],
    ['/:deviceId', 'delete', router.onboardingRateLimit]
  ];
  for (const [routePath, method, limiter] of expected) {
    const order = routeMiddlewareOrder(routePath, method, limiter);
    assert.ok(order.middlewareIndex >= 0, `${method.toUpperCase()} ${routePath} has limiter`);
    assert.ok(order.middlewareIndex < order.handlerIndex, `${method.toUpperCase()} ${routePath} limits before handler`);
  }
});

test('bounded artifact budget accommodates NAT fleets and remains independent of emergency stop', async (t) => {
  const ip = '203.0.113.43';
  const params = { deviceId: DEVICE_ID };
  t.after(() => {
    router.deviceArtifactRateLimit.resetKey(ip);
    router.stopRateLimit.resetKey(ip);
  });
  router.deviceArtifactRateLimit.resetKey(ip);
  router.stopRateLimit.resetKey(ip);
  // One manifest plus 18 files is 19 requests. Fifty-four successful calls
  // prove more than two complete attempts fit before we exercise the ceiling.
  for (let request = 0; request < 54; request += 1) {
    const result = await invokeRateLimiter(router.deviceArtifactRateLimit, ip, params);
    assert.equal(result.limited, false, `artifact request ${request + 1}`);
  }
  // Rotating attacker-controlled route IDs must not create a fresh budget.
  for (let request = 54; request < 1200; request += 1) {
    const rotatedParams = { deviceId: request.toString(16).padStart(24, '0') };
    const result = await invokeRateLimiter(router.deviceArtifactRateLimit, ip, rotatedParams);
    assert.equal(result.limited, false);
  }
  const exhausted = await invokeRateLimiter(router.deviceArtifactRateLimit, ip, {
    deviceId: 'f'.repeat(24)
  });
  assert.equal(exhausted.limited, true);
  assert.equal(exhausted.statusCode, 429);
  const emergencyStop = await invokeRateLimiter(router.stopRateLimit, ip);
  assert.equal(emergencyStop.limited, false);
});

test('emergency stop retains an independent budget after ordinary command quota exhaustion', async (t) => {
  const ip = '203.0.113.42';
  t.after(() => {
    router.commandRateLimit.resetKey(ip);
    router.stopRateLimit.resetKey(ip);
  });
  router.commandRateLimit.resetKey(ip);
  router.stopRateLimit.resetKey(ip);

  let ordinary;
  for (let index = 0; index <= 120; index += 1) {
    ordinary = await invokeRateLimiter(router.commandRateLimit, ip);
  }
  assert.equal(ordinary.limited, true);
  assert.equal(ordinary.statusCode, 429);

  const emergencyStop = await invokeRateLimiter(router.stopRateLimit, ip);
  assert.equal(emergencyStop.limited, false);
  assert.equal(emergencyStop.statusCode, 200);
});

test('snapshot upload rejects privacy disable between permission read admission and store reservation', async (t) => {
  const originalFindById = VoiceDevice.findById;
  const originalGetCommandStatus = reachyMiniService.getCommandStatus;
  t.after(async () => {
    VoiceDevice.findById = originalFindById;
    reachyMiniService.getCommandStatus = originalGetCommandStatus;
    await reachySnapshotService.cleanup();
  });
  await reachySnapshotService.cleanup();

  let releaseDeviceRead;
  let deviceReadStartedResolve;
  const deviceReadStarted = new Promise((resolve) => { deviceReadStartedResolve = resolve; });
  const heldDeviceRead = new Promise((resolve) => { releaseDeviceRead = resolve; });
  VoiceDevice.findById = async () => {
    deviceReadStartedResolve();
    await heldDeviceRead;
    return {
      _id: DEVICE_ID,
      deviceType: 'robot',
      settings: {
        registered: true,
        deviceTokenHash: hashDeviceToken('device-secret'),
        reachy: {
          privacyFault: null,
          safeSettings: { cameraEnabled: true, snapshotEnabled: true }
        }
      }
    };
  };
  reachyMiniService.getCommandStatus = () => ({
    commandId: 'snapshot-command',
    command: 'snapshot',
    status: 'started',
    terminal: false
  });

  const buffer = jpeg();
  const snapshotId = crypto.randomUUID();
  const req = fakeRequest({
    'x-homebrain-device-token': 'device-secret',
    'content-type': 'image/jpeg',
    'content-length': String(buffer.length)
  });
  req.params.snapshotId = snapshotId;
  req.body = buffer;
  const res = fakeResponse();
  const uploading = routeHandler('/:deviceId/snapshots/:snapshotId', 'post')(req, res);

  await deviceReadStarted;
  await reachySnapshotService.removeDevice(DEVICE_ID);
  releaseDeviceRead();
  await uploading;

  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /revoked before upload/i);
  assert.equal(reachySnapshotService.snapshots.has(snapshotId), false);
});

test('snapshot routes fail closed on a physical privacy fault and purge stored images', async (t) => {
  const originalGetRobot = reachyMiniService.getRobot;
  const originalTake = reachySnapshotService.take;
  t.after(() => {
    reachyMiniService.getRobot = originalGetRobot;
    reachySnapshotService.take = originalTake;
  });
  reachyMiniService.getRobot = async () => ({
    settings: {
      reachy: {
        privacyFault: 'camera shutdown could not be confirmed',
        safeSettings: { cameraEnabled: true, snapshotEnabled: true }
      }
    }
  });
  let takeCalled = false;
  reachySnapshotService.take = async () => { takeCalled = true; };
  const req = fakeRequest();
  req.params.snapshotId = crypto.randomUUID();
  const res = fakeResponse();

  await routeHandler('/:deviceId/snapshots/:snapshotId')(req, res);

  assert.equal(res.statusCode, 503);
  assert.match(res.body.message, /privacy state cannot be confirmed/i);
  assert.equal(takeCalled, false);
});

test('snapshot upload accepts only an active nonterminal snapshot command', async (t) => {
  const originalFindById = VoiceDevice.findById;
  const originalGetCommandStatus = reachyMiniService.getCommandStatus;
  t.after(() => {
    VoiceDevice.findById = originalFindById;
    reachyMiniService.getCommandStatus = originalGetCommandStatus;
  });
  VoiceDevice.findById = async () => ({
    _id: DEVICE_ID,
    deviceType: 'robot',
    settings: {
      registered: true,
      deviceTokenHash: hashDeviceToken('device-secret'),
      reachy: {
        privacyFault: null,
        safeSettings: { cameraEnabled: true, snapshotEnabled: true }
      }
    }
  });
  reachyMiniService.getCommandStatus = () => ({
    command: 'snapshot',
    status: 'completed',
    terminal: true
  });
  const buffer = jpeg();
  const req = fakeRequest({
    'x-homebrain-device-token': 'device-secret',
    'content-type': 'image/jpeg',
    'content-length': String(buffer.length)
  });
  req.params.snapshotId = crypto.randomUUID();
  req.body = buffer;
  const res = fakeResponse();

  await routeHandler('/:deviceId/snapshots/:snapshotId', 'post')(req, res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /active successful snapshot command/i);
});

test('snapshot retrieval rechecks current privacy permission and purges revoked images', async (t) => {
  const originalGetRobot = reachyMiniService.getRobot;
  const originalTake = reachySnapshotService.take;
  const originalRemoveDevice = reachySnapshotService.removeDevice;
  t.after(() => {
    reachyMiniService.getRobot = originalGetRobot;
    reachySnapshotService.take = originalTake;
    reachySnapshotService.removeDevice = originalRemoveDevice;
  });
  let takeCalled = false;
  let purgedDevice = null;
  reachyMiniService.getRobot = async () => ({
    settings: { reachy: { safeSettings: { cameraEnabled: false, snapshotEnabled: false } } }
  });
  reachySnapshotService.take = async () => { takeCalled = true; };
  reachySnapshotService.removeDevice = async (deviceId) => { purgedDevice = deviceId; };

  const request = fakeRequest();
  request.params.snapshotId = crypto.randomUUID();
  const response = fakeResponse();
  await routeHandler('/:deviceId/snapshots/:snapshotId')(request, response);

  assert.equal(response.statusCode, 403);
  assert.equal(takeCalled, false);
  assert.equal(purgedDevice, DEVICE_ID);
});

test('snapshot upload rejects array parameters and non-buffer bodies before authorization', async () => {
  const handler = routeHandler('/:deviceId/snapshots/:snapshotId', 'post');
  const arrayIdRequest = fakeRequest();
  arrayIdRequest.params.deviceId = [DEVICE_ID];
  arrayIdRequest.params.snapshotId = crypto.randomUUID();
  const arrayIdResponse = fakeResponse();
  await handler(arrayIdRequest, arrayIdResponse);
  assert.equal(arrayIdResponse.statusCode, 400);

  const originalFindById = VoiceDevice.findById;
  VoiceDevice.findById = async () => ({
    _id: DEVICE_ID,
    deviceType: 'robot',
    settings: {
      registered: true,
      deviceTokenHash: hashDeviceToken('device-secret'),
      reachy: { safeSettings: { cameraEnabled: true, snapshotEnabled: true } }
    }
  });
  try {
    const stringBodyRequest = fakeRequest({
      'x-homebrain-device-token': 'device-secret',
      'content-type': 'image/jpeg',
      'content-length': '4'
    });
    stringBodyRequest.params.snapshotId = crypto.randomUUID();
    stringBodyRequest.body = 'jpeg';
    const stringBodyResponse = fakeResponse();
    await handler(stringBodyRequest, stringBodyResponse);
    assert.equal(stringBodyResponse.statusCode, 400);
    assert.match(stringBodyResponse.body.message, /binary JPEG data/i);
  } finally {
    VoiceDevice.findById = originalFindById;
  }
});

test('snapshot upload accepts a normalized Buffer body with exact length', async (t) => {
  const originalFindById = VoiceDevice.findById;
  const originalGetCommandStatus = reachyMiniService.getCommandStatus;
  t.after(async () => {
    VoiceDevice.findById = originalFindById;
    reachyMiniService.getCommandStatus = originalGetCommandStatus;
    await reachySnapshotService.cleanup();
  });
  await reachySnapshotService.cleanup();
  VoiceDevice.findById = async () => ({
    _id: DEVICE_ID,
    deviceType: 'robot',
    settings: {
      registered: true,
      deviceTokenHash: hashDeviceToken('device-secret'),
      reachy: {
        privacyFault: null,
        safeSettings: { cameraEnabled: true, snapshotEnabled: true }
      }
    }
  });
  reachyMiniService.getCommandStatus = () => ({
    command: 'snapshot',
    status: 'started',
    terminal: false
  });
  const buffer = jpeg();
  const request = fakeRequest({
    'x-homebrain-device-token': 'device-secret',
    'content-type': 'image/jpeg',
    'content-length': String(buffer.byteLength)
  });
  request.params.snapshotId = crypto.randomUUID();
  request.body = buffer;
  const response = fakeResponse();

  await routeHandler('/:deviceId/snapshots/:snapshotId', 'post')(request, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.success, true);
  assert.equal(response.body.snapshot.bytes, buffer.byteLength);
});

test('bootstrap failures never reflect exception markup into the response', async (t) => {
  const originalFindById = VoiceDevice.findById;
  t.after(() => { VoiceDevice.findById = originalFindById; });
  VoiceDevice.findById = async () => {
    throw new Error('<img src=x onerror=alert(1)>');
  };
  const response = fakeResponse();
  await routeHandler('/:deviceId/bootstrap.sh')(fakeRequest(), response);
  assert.equal(response.statusCode, 500);
  assert.equal(response.contentType, 'text/plain');
  assert.equal(response.body, 'Failed to build bootstrap script');
  assert.equal(response.body.includes('<'), false);
});

test('live call requires HTTPS, an admin and a separately authenticated paired companion', async t => {
  const secret = crypto.randomBytes(32).toString('hex');
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  const transport = reachyMiniService.voiceWebSocket;
  t.after(() => {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
    reachyMiniService.voiceWebSocket = transport;
    require('../services/reachyCallService').end(DEVICE_ID);
  });
  const user = { _id: DEVICE_ID, role: 'admin', isActive: true, platforms: { homebrain: true } };
  const token = jwt.sign({ sub: user._id }, secret, { expiresIn: '1h' });
  const device = { _id: DEVICE_ID, deviceType: 'robot', settings: {
    registered: true, deviceTokenHash: hashDeviceToken('paired'), reachy: {
      capabilities: ['local_call'], conversation: { enabled: true, realtimeVoiceProfileId: 'voice' },
      safeSettings: { callsEnabled: true, cameraEnabled: true, snapshotEnabled: true,
        microphoneEnabled: true, wakeWordEnabled: true }
    }
  } };
  t.mock.method(UserService, 'get', async () => user);
  t.mock.method(VoiceDevice, 'findById', async () => device);
  t.mock.method(reachyMiniService, 'getRobot', async () => device);
  let invite;
  reachyMiniService.voiceWebSocket = {
    isCurrentAuthenticatedConnection: () => true,
    sendMessage(id, message) { invite = message; return true; }
  };
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json(), router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const admin = { Cookie: 'hbAccessToken=' + token };
  const robot = { 'X-HomeBrain-Device-Token': 'paired' };
  const post = (path, headers, body = {}, protocol = 'https') =>
    fetch('http://127.0.0.1:' + server.address().port + '/' + DEVICE_ID + '/calls/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': protocol, ...headers },
      body: JSON.stringify(body)
    });
  assert.equal((await post('start', admin, {}, 'http')).status, 403);
  assert.equal((await post('start', robot)).status, 401);
  const response = await post('start', admin);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const viewer = await response.json();
  assert.equal(invite.type, 'call_invite');
  const accept = { ticket: invite.ticket, accept: true };
  assert.equal((await post('robot', admin, accept)).status, 403);
  assert.equal((await post('robot', robot, accept)).status, 200);
  assert.equal((await (await post('viewer', admin, viewer)).json()).state, 'live');
  device.settings.reachy.safeSettings.callsEnabled = false;
  assert.equal((await post('robot', robot, invite)).status, 403);
  assert.equal((await post('viewer', admin, viewer)).status, 410);
});
