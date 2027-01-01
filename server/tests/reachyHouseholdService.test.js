const assert = require('node:assert/strict');
const test = require('node:test');
const { ReachyHouseholdService, commandFor, match, memoryNote, observation } = require('../services/reachyHouseholdService');

const OWNER = '111111111111111111111111';
const OTHER_ADMIN = '222222222222222222222222';

function evidence(face, voice, pitch = 0.52) {
  function encode(length, index) {
    const bytes = Buffer.alloc(length * 4);
    bytes.writeFloatLE(1, index * 4);
    return bytes.toString('base64');
  }
  return { version: 1, face: encode(128, face), voice: encode(192, voice), pitch };
}

function fixtures() {
  const rows = [];
  const query = resolve => ({
    select() { return this; },
    limit() { return this; },
    lean: async () => resolve()
  });
  const matches = (record, filter) => Object.entries(filter).every(([key, value]) => (
    key === 'notes.digest' ? !record.notes.some(note => note.digest === value.$ne)
      : Array.isArray(record[key]) ? record[key].includes(value) : record[key] === value
  ));
  const people = {
    find: filter => query(() => rows.filter(row => matches(row, filter))),
    findOne: filter => query(() => rows.find(row => matches(row, filter))),
    exists: async filter => rows.some(row => matches(row, filter)),
    countDocuments: async filter => rows.filter(row => matches(row, filter)).length,
    create: async fields => rows.push({
      ...fields, memoryEpoch: 0, permissionEpoch: 0, enrollmentId: 'enrolled-' + fields.name, notes: []
    }),
    findOneAndUpdate: (filter, update) => query(() => {
      const row = rows.find(record => matches(record, filter));
      if (!row) return null;
      Object.assign(row, update.$set);
      if (update.$inc) row.permissionEpoch += update.$inc.permissionEpoch;
      return row;
    }),
    updateOne: async (filter, update) => {
      const row = rows.find(record => matches(record, filter));
      if (!row) return { matchedCount: 0 };
      if (update.$set) Object.assign(row, update.$set);
      if (update.$inc) row.memoryEpoch += update.$inc.memoryEpoch;
      if (update.$push) row.notes = [...row.notes, ...update.$push.notes.$each].slice(update.$push.notes.$slice);
      return { matchedCount: 1 };
    }
  };
  const device = {
    _id: 'kenzie', deviceType: 'robot', status: 'online',
    settings: { reachy: { capabilities: ['household_identity'], safeSettings: {
      identityEnabled: true, cameraEnabled: true, microphoneEnabled: true, wakeWordEnabled: true
    } } }
  };
  const lock = { _id: 'front', name: 'FrontDoor Deadbolt', room: 'Entry' };
  let connected = true;
  let now = 1;
  const service = new ReachyHouseholdService({
    people, robots: { findById: () => query(() => device) },
    users: {
      exists: async ({ _id }) => [OWNER, OTHER_ADMIN].includes(_id),
      find: () => query(() => [{ _id: OWNER, name: 'Matt' }, { _id: OTHER_ADMIN, name: 'Avery' }])
    },
    devices: { find: () => query(() => [lock]), findOne: () => query(() => lock) },
    key: async () => Buffer.alloc(32, 1), now: () => now, publish: () => {}
  });
  service.words = () => 'blue boat green train';
  const turn = input => service.turn(device, input, () => connected);
  const finish = (challenge, said, sample) => turn({ id: challenge.capture.id, said, evidence: sample });
  async function enroll(name, role, index, memoryEnabled = true) {
    const invite = await service.invite(device, OWNER, { name, role, memoryEnabled });
    const start = await turn({ text: 'Let me introduce you to ' + name });
    const front = await finish(start, invite.code, evidence(index, index, 0.52));
    const up = await finish(front, service.words(), evidence(index, index, 0.39));
    const down = await finish(up, service.words(), evidence(index, index, 0.65));
    assert.match(down.answer, /saved your face and voice profile/);
    return rows.at(-1);
  }
  return { service, device, rows, turn, finish, enroll,
    disconnect: () => { connected = false; }, advance: ms => { now += ms; } };
}

test('normal turns favor a clear voice, fall back to a single face, and gate admin on both', () => {
  const people = [
    { _id: 'adult', samples: [observation(evidence(0, 0))] },
    { _id: 'child', samples: [observation(evidence(1, 1))] }
  ];
  assert.equal(match(observation(evidence(0, 0)), people, 'admin')._id, 'adult');
  assert.equal(match(observation(evidence(0, 1)), people, 'admin'), null);
  assert.equal(match(observation(evidence(0, 1)), people)._id, 'child');
  assert.equal(match(observation({ ...evidence(1, 1), face: null }), people)._id, 'child');
  assert.equal(match(observation({ ...evidence(0, 0), voice: null }), people)._id, 'adult');
  assert.equal(match(observation({ ...evidence(0, 0), face: null }), people, 'admin'), null);
  assert.equal(match(observation(evidence(1, 1)), [...people, { ...people[1], _id: 'duplicate' }]), null);
  assert.equal(observation({ ...evidence(0, 0), voice: '', face: '' }), null);
  assert.equal(observation({ ...evidence(0, 0), pitch: NaN }).face, null);
});

test('three people can use separate voice turns on the same device without a camera match', async () => {
  const { device, enroll, turn } = fixtures();
  await enroll('Matt', 'admin', 0);
  await enroll('Riley', 'member', 1);
  await enroll('Avery', 'member', 2);
  const text = 'Who am I?';
  for (const [index, name] of ['Matt', 'Riley', 'Avery', 'Matt'].entries()) {
    const voice = index % 3;
    assert.equal((await turn({ text, evidence: { ...evidence(0, voice), face: null } })).answer, `You're ${name}.`);
  }
  device.settings.reachy.safeSettings.cameraEnabled = false;
  assert.equal((await turn({ text, evidence: evidence(0, 1) })).answer, "You're Riley.");
  assert.match((await turn({ text: 'Lock the front door', evidence: evidence(0, 0) })).answer, /face and voice match/);
});

test('enrollment requires an admin invitation, its code, matching modalities, and multiple poses', async () => {
  const { device, service, rows, turn, finish } = fixtures();
  const text = 'Let me introduce you to Riley';
  assert.match((await turn({ text })).answer, /admin needs to invite/);
  const { code } = await service.invite(device, OWNER, { name: 'Riley', role: 'member', memoryEnabled: true });

  let start = await turn({ text });
  assert.match((await finish(start, 'wrong code', evidence(1, 1))).answer, /could not verify/);
  assert.match((await finish(start, code, evidence(1, 1))).answer, /could not verify/);
  start = await turn({ text });
  let front = await finish(start, code, evidence(1, 1));
  assert.match((await finish(front, service.words(), evidence(1, 0, 0.35))).answer, /could not verify/);
  start = await turn({ text });
  front = await finish(start, code, evidence(1, 1));
  assert.match((await finish(front, service.words(), evidence(1, 1))).answer, /could not verify/);
  assert.equal(rows.length, 0);
});

test('enrollment can recover from a misheard code and retry a sample without restarting', async () => {
  const { device, service, rows, turn, finish } = fixtures();
  const { code } = await service.invite(device, OWNER, { name: 'Riley', role: 'member', memoryEnabled: true });
  const start = await turn({ text: 'Let me introduce you to Riley', enrollmentVersion: 2 });
  assert.equal(start.capture.kind, 'enrollment_code');

  const retryCode = await finish(start, '');
  assert.equal(retryCode.capture.kind, 'enrollment_code');
  assert.notEqual(retryCode.capture.id, start.capture.id);
  assert.match(retryCode.answer, /repeat all six digits/);
  assert.ok(!retryCode.answer.includes(code));
  assert.equal((await finish(start, code)).capture, undefined);

  const front = await finish(retryCode, code);
  assert.notEqual(front.capture.kind, 'enrollment_code');
  assert.match(front.answer, /look straight at me/);
  assert.equal(rows.length, 0);
  const retryFace = await finish(front, service.words(), { ...evidence(1, 1), face: null });
  assert.match(retryFace.answer, /clearer view of one face/);
  const retryVoice = await finish(retryFace, service.words(), { ...evidence(1, 1), voice: null });
  assert.match(retryVoice.answer, /clearer voice sample/);
  const up = await finish(retryVoice, service.words(), evidence(1, 1, 0.52));
  assert.match(up.answer, /up/);
  const retryPose = await finish(up, service.words(), evidence(1, 1, 0.52));
  assert.match(retryPose.answer, /more head movement/);
  assert.notEqual(retryPose.capture.id, up.capture.id);
  const down = await finish(retryPose, service.words(), evidence(1, 1, 0.39));
  assert.match(down.answer, /down/);
  const completed = await finish(down, service.words(), evidence(1, 1, 0.65));
  assert.match(completed.answer, /saved your face and voice profile/);
  assert.equal(completed.capture, undefined);
  assert.equal(rows.length, 1);
});

test('enrollment code retries remain limited and pending samples expire with the invitation', async () => {
  const { device, service, rows, turn, finish, advance } = fixtures();
  const introduction = { text: 'Let me introduce you to Riley', enrollmentVersion: 2 };
  const invitation = () => service.invite(device, OWNER, { name: 'Riley', role: 'member', memoryEnabled: false });
  await invitation();
  let challenge = await turn(introduction);
  for (let attempt = 0; attempt < 3; attempt++) challenge = await finish(challenge, 'wrong code');
  assert.equal(challenge.capture, undefined);
  assert.match(challenge.answer, /Create a new enrollment code/);
  assert.match((await turn(introduction)).answer, /admin needs to invite/);

  const { code } = await invitation();
  advance(10 * 60_000 - 5000);
  challenge = await turn(introduction);
  const front = await finish(challenge, code);
  advance(6000);
  const expired = await finish(front, service.words(), evidence(1, 1));
  assert.equal(expired.capture, undefined);
  assert.match(expired.answer, /Create a new enrollment code/);
  assert.equal(rows.length, 0);
});

test('one natural speaking sample enrolls a person after their code and both signals are verified', async () => {
  const { device, service, rows, turn, finish } = fixtures();
  const { code } = await service.invite(device, OWNER, { name: 'Riley', role: 'member', memoryEnabled: true });
  const start = await turn({ text: 'Let me introduce you to Riley', enrollmentVersion: 3 });
  assert.equal(start.capture.kind, 'enrollment_code');
  assert.match(start.answer, /say the six digits from HomeBrain at your normal pace/);
  const codeRetry = await finish(start, 'wrong code', evidence(1, 1));
  assert.equal(codeRetry.capture.kind, 'enrollment_code');
  assert.match(codeRetry.answer, /repeat all six digits at your normal pace/);

  const digits = 'zero one two three four five six seven eight nine'.split(' ');
  const spokenCode = Array.from(code, digit => digits[Number(digit)]).join(' ');
  const sample = await finish(codeRetry, spokenCode);
  assert.equal(sample.capture.kind, 'enrollment_sample');
  assert.match(sample.answer, /tell me something you like/);
  assert.equal(rows.length, 0);

  const faceRetry = await finish(sample, '', { ...evidence(1, 1), face: null });
  assert.equal(faceRetry.capture.kind, 'enrollment_sample');
  assert.notEqual(faceRetry.capture.id, sample.capture.id);
  assert.match(faceRetry.answer, /clearer view of one face/);
  const voiceRetry = await finish(faceRetry, '', { ...evidence(1, 1), voice: null });
  assert.equal(voiceRetry.capture.kind, 'enrollment_sample');
  assert.match(voiceRetry.answer, /clearer voice sample/);
  assert.equal(rows.length, 0);

  const completed = await finish(voiceRetry, '', evidence(1, 1));
  assert.match(completed.answer, /saved your face and voice profile/);
  assert.equal(completed.capture, undefined);
  assert.equal(rows.length, 1);
  assert.equal((await turn({ text: 'Who am I?', evidence: { ...evidence(1, 1), face: null } })).answer, "You're Riley.");
});

test('door approval is bound to the linked administrator and consumed before control', async () => {
  const { service, device, turn, finish, enroll } = fixtures();
  await enroll('Matt', 'admin', 0);
  await enroll('Riley', 'member', 1);
  const text = 'Unlock the front door';
  assert.match((await turn({ text, evidence: evidence(1, 1) })).answer, /enrolled Reachy administrator/);
  assert.match((await turn({ text, evidence: evidence(0, 1) })).answer, /enrolled Reachy administrator/);
  const start = await turn({ text, evidence: evidence(0, 0) });
  assert.equal((await service.status(device, OWNER)).approval, null);
  await finish(start, service.words(), evidence(0, 0));
  const { approval } = await service.status(device, OWNER);
  assert.equal(approval.action, 'unlock');
  assert.equal((await service.status(device, 'other')).approval, null);
  const calls = [];
  const control = async (...args) => calls.push(args);
  await assert.rejects(service.approve('kenzie', approval.id, 'other', true, control), /expired|administrator/);
  const results = await Promise.allSettled([
    service.approve('kenzie', approval.id, OWNER, true, control),
    service.approve('kenzie', approval.id, OWNER, true, control)
  ]);
  assert.equal(results.filter(entry => entry.status === 'fulfilled').length, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 2), ['front', 'unlock']);
  assert.equal(calls[0][3].command.actor, OWNER);
});

test('an administrator can list identities and assign different lock and unlock permissions', async () => {
  const { service, device, turn, finish, enroll } = fixtures();
  const person = await enroll('Riley', 'member', 2);
  const before = await service.status(device, OWNER);
  assert.equal(before.people.length, 1);
  assert.equal(before.people[0].name, 'Riley');
  assert.deepEqual(before.people[0].doorActions, []);
  assert.deepEqual(before.approvers.map(account => account.id), [OWNER, OTHER_ADMIN]);

  await assert.rejects(service.setPermissions('kenzie', person._id, {
    role: 'member', approverId: null, doorActions: ['unlock']
  }), /cannot request door actions/);
  await assert.rejects(service.setPermissions('kenzie', person._id, {
    role: 'admin', approverId: '777777777777777777777777', doorActions: ['lock']
  }), /active HomeBrain administrator/);
  await assert.rejects(service.setPermissions('different-robot', person._id, {
    role: 'admin', approverId: OTHER_ADMIN, doorActions: ['lock']
  }), /no longer enrolled/);

  const change = await service.setPermissions('kenzie', person._id, {
    role: 'admin', approverId: OTHER_ADMIN, doorActions: ['lock']
  });
  assert.deepEqual(change.doorActions, ['lock']);
  const observed = evidence(2, 2);
  assert.match((await turn({ text: 'Unlock the front door', evidence: observed })).answer, /permission/);
  const challenge = await turn({ text: 'Lock the front door', evidence: observed });
  await finish(challenge, service.words(), observed);
  assert.equal((await service.status(device, OWNER)).approval, null);
  const { approval } = await service.status(device, OTHER_ADMIN);
  assert.equal(approval.action, 'lock');

  await service.setPermissions('kenzie', person._id, {
    role: 'member', approverId: null, doorActions: []
  });
  assert.equal((await service.status(device, OTHER_ADMIN)).approval, null);
  await assert.rejects(service.approve('kenzie', approval.id, OTHER_ADMIN, true, () => {
    assert.fail('Revoked permission reached the actuator');
  }), /expired|administrator/);
});

test('verified purge clears only the requesting speaker and invalidates older memory writes', async () => {
  const { service, turn, finish, enroll } = fixtures();
  const matt = { ...await enroll('Matt', 'admin', 0) };
  const riley = { ...await enroll('Riley', 'member', 1) };
  await service.remember(matt, 'I like gardening');
  await service.remember(matt, 'I like gardening');
  await service.remember(riley, 'I prefer short answers');
  assert.deepEqual(await service.recall(matt), ['I like gardening']);
  assert.deepEqual(await service.recall(riley), ['I prefer short answers']);
  const recent = [{ role: 'user', content: 'Tell me about rockets' }];
  service.keepRecentHistory(riley, 'scope', recent);
  assert.deepEqual(service.recentHistory(riley, 'scope'), recent);
  assert.deepEqual(service.recentHistory(matt, 'scope'), []);

  const text = 'Clear my conversation history';
  let start = await turn({ text, evidence: evidence(1, 1) });
  assert.match((await finish(start, service.words(), evidence(0, 0))).answer, /could not verify/);
  assert.deepEqual(await service.recall(riley), ['I prefer short answers']);
  start = await turn({ text, evidence: { ...evidence(1, 1), face: null } });
  assert.match((await finish(start, service.words(), { ...evidence(1, 1), face: null })).answer, /cleared your conversation memories/);
  assert.equal(await service.memoryIsCurrent(riley), false);
  assert.deepEqual(service.recentHistory(riley, 'scope'), []);
  await service.remember(riley, 'I love racquetball');
  assert.deepEqual(await service.recall({ ...riley, memoryEpoch: 1 }), []);
  assert.deepEqual(await service.recall(matt), ['I like gardening']);
});

test('face-only memory deletion requires a fresh prompted head pose', async () => {
  const { service, turn, finish, enroll } = fixtures();
  await enroll('Riley', 'member', 1);
  const text = 'Clear my conversation history';
  const front = { ...evidence(1, 1), voice: null };
  let start = await turn({ text, evidence: front });
  assert.match((await finish(start, service.words(), front)).answer, /could not verify/);
  start = await turn({ text, evidence: front });
  const pose = { ...front, pitch: start.answer.includes('slightly up') ? 0.36 : 0.68 };
  assert.match((await finish(start, service.words(), pose)).answer, /cleared your conversation memories/);
});

test('expiration and socket replacement prevent use of a previously issued challenge', async () => {
  const { service, turn, finish, enroll, disconnect, advance } = fixtures();
  await enroll('Matt', 'admin', 0);
  const request = { text: 'Lock the front door', evidence: evidence(0, 0) };
  const expired = await turn(request);
  advance(61_000);
  assert.match((await finish(expired, service.words(), evidence(0, 0))).answer, /could not verify/);
  const oldSocket = await turn(request);
  disconnect();
  assert.match((await finish(oldSocket, service.words(), evidence(0, 0))).answer, /could not verify/);
});

test('only direct supported door and purge requests are routed, and secrets are skipped in notes', () => {
  assert.deepEqual(commandFor('Please unlock the front door.'), { kind: 'lock', action: 'unlock', name: 'front door' });
  assert.equal(commandFor('Unlock the front door and the garage'), null);
  assert.equal(commandFor('Tell Riley to unlock the front door'), null);
  assert.equal(commandFor('Clear Riley’s conversation history'), null);
  assert.equal(commandFor('Forget everything you know about me').kind, 'purge');
  assert.equal(memoryNote('Remember that my password is secret'), null);
  assert.equal(memoryNote('Please remember I prefer concise replies.'), 'I prefer concise replies');
});

test('arrival uses only an enrolled face and assigned voice, without changing permissions', async () => {
  const { service, device, enroll, advance } = fixtures();
  const matt = await enroll('Matt', 'admin', 0);
  const heather = await enroll('Heather', 'member', 1);
  device.supportedWakeWords = ['Hey Anna', 'Hey Henry'];
  device.settings.reachy.conversation = { enabled: true };
  const safe = device.settings.reachy.safeSettings;
  safe.presenceDetectionEnabled = true;
  safe.personality = { enabled: true, greetings: true, cooldownMinutes: 10 };
  const greet = index => service.greeting(device, evidence(index, 0), () => true);
  assert.equal(await greet(0), null);
  await assert.rejects(service.setPersonality(device, matt._id, 'hey unknown'), { status: 400 });
  await service.setPersonality(device, matt._id, 'hey anna');
  await service.setPersonality(device, heather._id, 'hey henry');
  assert.equal(matt.permissionEpoch, 0);
  assert.equal((await greet(0)).wakeWord, 'Hey Anna');
  assert.equal((await greet(1)).wakeWord, 'Hey Henry');
  assert.equal(await greet(0), null);
  assert.equal(await greet(2), null);
  advance(610000);
  safe.cameraEnabled = false;
  assert.equal(await greet(0), null);
  safe.cameraEnabled = true;
  assert.equal((await greet(0)).wakeWord, 'Hey Anna');
  device.supportedWakeWords = ['Hey Anna'];
  assert.equal(await greet(1), null);
});

test('conversation reminders are encrypted, scoped, delayed and delivered once', async () => {
  const { service, enroll, advance } = fixtures();
  const person = await enroll('Matt', 'member', 0);
  const voice = { ...person, matchedBy: 'voice' };
  const connected = () => true;
  const ask = text => service.personalRequest(voice, text, { enabled: true, reminders: true }, connected);
  assert.equal(await ask('Remind me to order batteries' + '!'.repeat(700)), null);
  assert.match(await ask('Remind me to order batteries.!?'), /saved/);
  assert.doesNotMatch(person.reminder, /batteries/);
  assert.equal(await service.takeReminder(voice, connected), '');
  advance(35000);
  assert.equal(await service.takeReminder({ ...voice, matchedBy: 'face' }, connected), '');
  assert.match(await service.takeReminder(voice, connected), /order batteries/);
  assert.equal(await service.takeReminder(voice, connected), '');
  assert.match(await ask('Remind me to order batteries tomorrow'), /cannot schedule/);
  await ask('Remind me to clean the desk');
  await ask('Cancel my reminder');
  assert.equal(person.reminder, null);
});

test('workflow drafts expire and are visible only to the linked administrator', async () => {
  const { service, device, enroll, advance } = fixtures();
  const person = await enroll('Matt', 'admin', 0);
  const traits = { enabled: true, workflowDrafts: true };
  device.settings.reachy.safeSettings.personality = traits;
  const ask = matchedBy => service.personalRequest({ ...person, matchedBy },
    'Draft a workflow that turns the office lights on every morning.', traits, () => true);
  assert.match(await ask('face'), /both/);
  assert.match(await ask('both'), /Nothing has run/);
  assert.equal((await service.status(device, OTHER_ADMIN)).workflowDraft, undefined);
  assert.match((await service.status(device, OWNER)).workflowDraft.text, /office lights/);
  advance(610000);
  assert.equal((await service.status(device, OWNER)).workflowDraft, undefined);
});
