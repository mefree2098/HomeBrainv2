const test = require('node:test');
const assert = require('node:assert/strict');
const { ReachyCalls } = require('../services/reachyCallService');

function setup(t) {
  let now = 0;
  const calls = new ReachyCalls(() => now);
  t.after(() => clearInterval(calls.timer));
  const safeSettings = { callsEnabled: true, cameraEnabled: true, snapshotEnabled: true,
    microphoneEnabled: true, wakeWordEnabled: true };
  const reachy = { safeSettings, capabilities: ['local_call'],
    conversation: { enabled: true, realtimeVoiceProfileId: 'voice' } };
  const device = { _id: 'robot', settings: { reachy } };
  let connected = true;
  function start() {
    let robot;
    const viewer = calls.start(device, 'admin', () => connected, message => {
      robot = message.ticket;
      return true;
    }).ticket;
    assert.notEqual(viewer, robot);
    return {
      robot: input => calls.exchange('robot', { ticket: robot, ...input }, null),
      viewer: (input, owner = 'admin') => calls.exchange('robot', { ticket: viewer, ...input }, owner)
    };
  }
  return { start, reachy, advance: ms => { now += ms; }, disconnect: () => { connected = false; } };
}

test('a missing permission or physical privacy fault blocks calls', t => {
  const { start, reachy } = setup(t);
  for (const key of Object.keys(reachy.safeSettings)) {
    delete reachy.safeSettings[key];
    assert.throws(start, /Enable calls/);
    reachy.safeSettings[key] = true;
  }
  reachy.privacyFault = 'fault';
  assert.throws(start, /Enable calls/);
});

test('each call requires fresh robot acceptance and distinct endpoint credentials', t => {
  const { start } = setup(t);
  const { robot, viewer } = start();
  assert.throws(start, /progress/);
  assert.throws(() => viewer({}, 'other'), /ended/);
  assert.throws(() => viewer({}, null), /ended/);
  assert.throws(() => viewer({ accept: true }), /consent/);
  const audio = 'AQI=';
  const jpeg = '/9j/2Q==';
  assert.throws(() => robot({ accept: true, jpeg }), /consent/);
  assert.throws(() => viewer({ audio }), /consent/);
  assert.equal(viewer().state, 'ringing');
  assert.equal(robot({ accept: true }).state, 'live');
  assert.throws(() => robot({ jpeg: audio }), /frame/);
  assert.throws(() => viewer({ audio: 'AQ==' }), /frame/);
  robot({ audio, jpeg });
  assert.deepEqual(viewer({ audio }), { state: 'live', audio, jpeg, remaining: 120000 });
  assert.equal(robot().audio, audio);
  assert.equal(viewer().jpeg, undefined);
  assert.equal(viewer().audio, '');
  robot({ end: true });
  const next = start();
  assert.throws(() => robot({ accept: true }), /ended/);
  assert.throws(() => viewer(), /ended/);
  assert.equal(next.viewer().state, 'ringing');
  next.viewer({ end: true });
  assert.throws(() => next.robot(), /ended/);
});

for (const reason of ['disconnect', 'silence', 'unanswered', 'duration']) {
  test('call expires on ' + reason, t => {
    const { start, advance, disconnect } = setup(t);
    const { robot, viewer } = start();
    if (reason !== 'unanswered') robot({ accept: true });
    if (reason === 'disconnect') disconnect();
    else if (reason === 'silence') {
      advance(3000);
      viewer();
      advance(2000);
    } else {
      const duration = reason === 'duration' ? 120000 : 45000;
      for (let i = 0; i < duration; i += 3000) {
        robot();
        viewer();
        advance(3000);
      }
    }
    assert.throws(() => viewer(), /ended/);
    assert.throws(() => robot(), /ended/);
  });
}
