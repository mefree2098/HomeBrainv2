const { randomUUID } = require('node:crypto');
const { problem } = require('./localModelHttp');

function allowed(device) {
  const robot = device?.settings?.reachy;
  const settings = robot?.safeSettings;
  return !robot?.privacyFault && robot?.capabilities?.includes('local_call')
    && settings?.callsEnabled === true && settings.cameraEnabled === true && settings.snapshotEnabled === true
    && settings.microphoneEnabled === true && settings.wakeWordEnabled === true
    && robot.conversation?.enabled === true && Boolean(robot.conversation.realtimeVoiceProfileId);
}

function media(value, jpeg = false) {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > (jpeg ? 2800000 : 44000)) throw problem(400, 'Invalid media size.');
  const data = Buffer.from(value, 'base64');
  if (data.toString('base64') !== value || (jpeg
    ? data.length < 4 || data.readUInt16BE() !== 0xffd8 || data.readUInt16BE(data.length - 2) !== 0xffd9
    : data.length % 2 !== 0)) throw problem(400, 'Invalid call frame.');
  return value;
}

// One short, non-resumable session per robot. Only the newest image and up to one second of audio.
class ReachyCalls {
  constructor(now = Date.now) {
    this.now = now;
    this.sessions = new Map();
    this.timer = setInterval(() => {
      for (const id of this.sessions.keys()) this.current(id);
    }, 1000);
    this.timer.unref();
  }

  end(id) {
    this.sessions.delete(String(id));
  }

  current(id) {
    const call = this.sessions.get(id);
    if (!call) return null;
    if (!call.connected() || this.now() >= Math.min(call.expires, call.viewerAt + 5000, call.robotAt + 5000)) {
      this.end(id);
      return null;
    }
    return call;
  }

  start(device, owner, connected, send) {
    const id = String(device._id);
    if (!allowed(device)) throw problem(403, 'Enable calls, camera, snapshots, microphone, wake words and a conversation voice.');
    if (!connected() || device.settings.reachy.state?.awake === false) throw problem(409, 'Reachy is asleep or offline.');
    if (this.current(id)) throw problem(409, 'Another call is in progress.');
    const now = this.now();
    const call = {
      owner, connected, viewer: randomUUID(), robot: randomUUID(), live: false, expires: now + 45000,
      viewerAt: now, robotAt: now, viewerAudio: Buffer.alloc(0), robotAudio: Buffer.alloc(0), jpeg: ''
    };
    this.sessions.set(id, call);
    if (!send({ type: 'call_invite', ticket: call.robot })) {
      this.end(id);
      throw problem(409, 'Could not reach the robot.');
    }
    return { ticket: call.viewer, state: 'ringing' };
  }

  exchange(id, input, owner) {
    const call = this.current(id);
    const robot = owner === null;
    if (!call || !input || (robot ? input.ticket !== call.robot : owner !== call.owner || input.ticket !== call.viewer)) {
      throw problem(410, 'Call unavailable or ended.');
    }
    if (input.end === true) {
      this.end(id);
      return { state: 'ended' };
    }
    const now = this.now();
    if (robot) call.robotAt = now;
    else call.viewerAt = now;
    if (!call.live) {
      if (input.audio || input.jpeg || (!robot && input.accept)) throw problem(403, 'Waiting for local consent.');
      if (!robot || input.accept !== true) return { state: 'ringing' };
      call.live = true;
      call.expires = now + 120000;
    }
    const incoming = robot ? 'robotAudio' : 'viewerAudio';
    const outgoing = robot ? 'viewerAudio' : 'robotAudio';
    const audio = media(input.audio);
    if (audio) call[incoming] = Buffer.concat([call[incoming], Buffer.from(audio, 'base64')]).subarray(-32000);
    if (robot && input.jpeg) call.jpeg = media(input.jpeg, true);
    const reply = {
      state: 'live', remaining: call.expires - now, audio: call[outgoing].toString('base64'),
      ...(!robot && call.jpeg ? { jpeg: call.jpeg } : {})
    };
    call[outgoing] = Buffer.alloc(0);
    if (!robot) call.jpeg = '';
    return reply;
  }
}

module.exports = new ReachyCalls();
module.exports.ReachyCalls = ReachyCalls;
module.exports.allowed = allowed;
