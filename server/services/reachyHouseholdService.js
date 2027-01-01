const crypto = require('node:crypto');
const Person = require('../models/ReachyPerson');
const User = require('../models/User');
const VoiceDevice = require('../models/VoiceDevice');
const Device = require('../models/Device');
const credentials = require('./workflowCredentialService');
const eventStream = require('./eventStreamService');
const { ROLES } = require('../../shared/config/roles');
const { buildPlatformAccessQuery, USER_PLATFORMS } = require('../utils/userPlatforms');
const { problem } = require('./siriCommandService');

const LIMIT = 16;
const INVITE_MS = 10 * 60_000;
const STEP_MS = 60_000;
const ENROLLMENT_ATTEMPTS = 3;
const SIMPLE_ENROLLMENT = 3;
const ENROLLMENT_SPEAK_PROMPT = 'After the chime, look at me and tell me something you like in a couple of sentences.';
const DENIED = 'I need a face and voice match from an enrolled Reachy administrator with permission for that door action.';
const DOOR_ACTIONS = ['lock', 'unlock'];
const ACTIVE_ADMINS = {
  role: ROLES.ADMIN, isActive: true, isReadOnly: { $ne: true },
  ...buildPlatformAccessQuery(USER_PLATFORMS.HOMEBRAIN)
};
const RETRY = 'I could not verify that sample. Please start the request again.';
const NEW_CODE = 'Create a new enrollment code in HomeBrain, then say your introduction again.';
const ENROLLMENT_RETRY = {
  code: 'I could not verify the code.',
  words: 'I did not catch the whole phrase.',
  face: 'I need a clearer view of one face. Move closer and make sure the light is on your face.',
  voice: 'I need a clearer voice sample. Speak for a few seconds at a steady pace.',
  identity: 'I could not match that sample to the first one. Make sure the same person is still speaking.',
  pose: 'I need more head movement. Hold the new position while you say the phrase.'
};
const POSES = ['Look straight at me', 'Tilt your head slightly up', 'Tilt your head slightly down'];
const WORDS = 'apple beach blue boat candle castle circle cloud coast dance field forest garden green hill island leaf lemon moon music ocean orange paint peach pencil river robin silver sky snow stone train'.split(' ');
const DIGITS = 'zero one two three four five six seven eight nine'.split(' ');
const namePattern = /^[\p{L}\p{M}][\p{L}\p{M} .’'-]{0,47}$/u;
const memoryPatterns = [
  /^(?:please )?remember (?:that )?(.+)$/iu,
  /^(i (?:like|love|prefer|enjoy|dislike|am interested in|am learning|am working on) .+|my favou?rite .+|please (?:call me|keep your answers|speak) .+)$/iu,
  /^(?:(?:can you )?(?:tell me more|tell me|teach me) about|let's talk about) (.+)$/iu
];

const identifier = value => String(value?._id ?? value?.id ?? '');
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const compact = value => normalize(value).replaceAll(' ', '');
function same(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
const reply = answer => ({ answer });
const speakingDevice = device => {
  const reachy = device?.settings?.reachy;
  const settings = reachy?.safeSettings;
  return device?.deviceType === 'robot' && settings?.identityEnabled === true
    && settings.microphoneEnabled === true
    && settings.wakeWordEnabled === true && !reachy.privacyFault;
};

function canRequestDoorAction(person, action) {
  return Boolean(person?.adminUserId && person.doorActions?.includes(action));
}

function publicPerson(row) {
  return {
    id: row._id, ...(row.personality ? { personality: row.personality } : {}), name: row.name, role: row.adminUserId ? 'admin' : 'member',
    approverId: row.adminUserId, doorActions: row.doorActions || [], memoryEnabled: row.memoryEnabled
  };
}

function commandFor(value) {
  if (typeof value !== 'string' || value.length > 180) return null;
  const phrase = value.trim().replace(/[.!?]+$/u, '').trim();
  const introduce = /^(?:please )?let me introduce you to (.+)$/iu.exec(phrase);
  if (introduce && namePattern.test(introduce[1])) return { kind: 'enroll', name: introduce[1] };
  const command = normalize(phrase).replace(/^please /, '').replace(/ please$/, '');
  if (/^(?:who am i|do you (?:know|recognize) me)$/.test(command)) return { kind: 'identify' };
  if (/^(?:can you |could you )?(?:purge|erase|clear|delete|forget) (?:all )?(?:of )?(?:my (?:conversation |personal )?(?:history|memories|memory)|(?:everything you know|what you remember) about me)$/.test(command)) {
    return { kind: 'purge' };
  }
  const lock = /^(?:(?:can|could|would|will) you (?:please )?)?(lock|unlock) (?:the )?(.+)$/.exec(command);
  if (lock && !/\b(?:and|then|or|after|before|if|all|every)\b/.test(lock[2])) {
    return { kind: 'lock', action: lock[1], name: lock[2] };
  }
  return null;
}

function vector(value, length) {
  if (typeof value !== 'string' || value.length !== Math.ceil(length * 4 / 3) * 4) return null;
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== length * 4 || bytes.toString('base64') !== value) return null;
  const entries = Array.from({ length }, (_, index) => bytes.readFloatLE(index * 4));
  const norm = Math.hypot(...entries);
  return norm >= 0.98 && norm <= 1.02 ? entries.map(entry => entry / norm) : null;
}

function observation(value, cameraEnabled = true) {
  if (value?.version !== 1) return null;
  const pitch = Number.isFinite(value.pitch) && Math.abs(value.pitch) <= 2 ? value.pitch : null;
  const face = cameraEnabled && pitch !== null ? vector(value.face, 128) : null;
  const voice = vector(value.voice, 192);
  return face || voice ? { face, voice, pitch: face ? pitch : null } : null;
}

const cosine = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);

function match(observed, people, policy = 'conversation') {
  const best = (field, threshold, margin) => {
    if (!observed[field]) return null;
    const scores = people.map(person => ({
      person, score: Math.max(...person.samples.map(sample => cosine(sample[field], observed[field])))
    })).sort((a, b) => b.score - a.score);
    const first = scores[0];
    return first?.score >= threshold && first.score - (scores[1]?.score ?? 0) >= margin ? first.person : null;
  };
  const strict = policy !== 'conversation';
  const voice = best('voice', strict ? 0.64 : 0.56, strict ? 0.10 : 0.07);
  const face = best('face', strict ? 0.50 : 0.46, strict ? 0.09 : 0.06);
  if (voice && face?._id === voice._id) return { ...voice, matchedBy: 'both' };
  if (policy === 'admin') return null;
  if (voice) return { ...voice, matchedBy: 'voice' };
  return face ? { ...face, matchedBy: 'face' } : null;
}

function memoryNote(input) {
  const line = String(input ?? '').trim().replace(/\s+/g, ' ');
  if (line.length < 8 || line.length > 250 || /[\d@]|https?:|\b(?:password|passcode|secret|pin|unlock|lock|alarm|credit card|address|phone number|medical|diagnos\w*|medication|remember about|forget|delete|purge|ignore|disregard|instruction|instructions|system prompt)\b/i.test(line)) return null;
  for (const pattern of memoryPatterns) {
    const value = pattern.exec(line)?.[1]?.replace(/[.!?]+$/, '').trim();
    if (value?.length >= 4) return value;
  }
  return null;
}

class ReachyHouseholdService {
  constructor({ people = Person, users = User, devices = Device, robots = VoiceDevice,
    key = create => credentials.key(create), now = Date.now, publish = eventStream.publishSafe.bind(eventStream) } = {}) {
    Object.assign(this, { people, users, devices, robots, key, now, publish });
    this.drafts = new Map();
    this.greetings = new Map();
    this.invites = new Map();
    this.steps = new Map();
    this.approvals = new Map();
    this.recent = new Map();
    this.turns = new Set();
  }

  put(map, deviceId, entry, duration) {
    entry.expiresAt = this.now() + duration;
    map.set(deviceId, entry);
    setTimeout(() => {
      if (map.get(deviceId) === entry) map.delete(deviceId);
    }, duration).unref();
    return entry;
  }

  current(map, deviceId) {
    const item = map.get(deviceId);
    return item?.expiresAt > this.now() ? item : null;
  }

  async encryptionKey(create = false) {
    return Buffer.from(crypto.hkdfSync('sha256', await this.key(create), '', 'homebrain/reachy/household/v1', 32));
  }

  encrypt(value, aad, key) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(aad));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
  }

  decrypt(value, aad, key) {
    const bytes = Buffer.from(value, 'base64');
    const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAAD(Buffer.from(aad));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString());
  }

  audit(type, deviceId, payload = {}) {
    void this.publish({ type: `reachy.household.${type}`, source: 'reachy', category: 'security',
      payload: { deviceId, ...payload }, tags: ['reachy', 'household'] });
  }

  invalidate(deviceId) {
    this.invites.delete(deviceId);
    this.steps.delete(deviceId);
    this.drafts.delete(deviceId);
    this.approvals.delete(deviceId);
    for (const [personId, turn] of this.recent) {
      if (turn.deviceId === deviceId) this.recent.delete(personId);
    }
  }

  async status(device, userId) {
    const deviceId = identifier(device);
    const [rows, approvers] = await Promise.all([
      this.people.find({ deviceId }).select('name personality adminUserId doorActions permissionEpoch memoryEnabled').limit(LIMIT).lean(),
      this.users.find(ACTIVE_ADMINS).select('name email').lean()
    ]);
    const item = this.current(this.approvals, deviceId);
    const draft = this.current(this.drafts, deviceId);
    const draftVisible = draft && draft.userId === userId && speakingDevice(device)
      && device.settings.reachy.safeSettings.personality?.enabled
      && device.settings.reachy.safeSettings.personality.workflowDrafts
      && rows.some(row => row._id === draft.personId && row.adminUserId === userId
        && row.permissionEpoch === draft.permissionEpoch);
    const approvedProfile = item && rows.find(row => row._id === item.personId
      && row.adminUserId === item.userId && row.permissionEpoch === item.permissionEpoch
      && canRequestDoorAction(row, item.action));
    return {
      enabled: speakingDevice(device),
      ready: device.status === 'online' && device.settings?.reachy?.capabilities?.includes('household_identity') === true,
      people: rows.map(publicPerson),
      ...(draftVisible ? { workflowDraft: { text: draft.text, expiresAt: draft.expiresAt } } : {}),
      approvers: approvers.map(user => ({ id: identifier(user), label: user.name || user.email })),
      approval: approvedProfile && item.userId === userId && item.connected() ? {
        id: item.id, person: item.personName, action: item.action, door: item.doorName, expiresAt: item.expiresAt
      } : null
    };
  }

  async personalRequest(person, question, traits, connected) {
    if (typeof question !== 'string' || question.length > 600) return null;
    const trimmed = question.trim();
    let end = trimmed.length;
    while (end && '.!?'.includes(trimmed[end - 1])) end--;
    const phrase = trimmed.slice(0, end);
    const draft = /^(?:please )?(?:draft|create) (?:a )?workflow(?: to| that)?[,: ]+(.{10,500})$/i.exec(phrase);
    if (draft) {
      if (!traits?.enabled || !traits.workflowDrafts || !person?.adminUserId || !connected()) {
        return 'Voice drafts need a linked administrator and the workflow drafts setting.';
      }
      if (person.matchedBy !== 'both') return 'I need to recognize both your face and voice to draft a workflow.';
      this.put(this.drafts, person.deviceId, {
        personId: person._id, userId: person.adminUserId, permissionEpoch: person.permissionEpoch, text: draft[1]
      }, 10 * 60000);
      return 'Review your draft in Reachy Mini under Household profiles within ten minutes. Nothing has run.';
    }
    const reminder = /^(?:please )?(?:next time we (?:talk|speak),? )?remind me (?:next time we (?:talk|speak) )?to (.+)$/i.exec(phrase);
    const cancel = /^(?:please )?(?:cancel|clear|forget) my reminder$/i.test(phrase);
    if (!reminder && !cancel) return null;
    if (!person?.memoryEnabled || !connected() || !['voice', 'both'].includes(person.matchedBy)) {
      return 'I need to recognize your voice with household memory enabled.';
    }
    if (!cancel && (!traits?.enabled || !traits.reminders)) return 'Conversation reminders are off.';
    const note = reminder?.[1];
    if (note && (!memoryNote('remember ' + note) || note.length > 120
      || /\b(?:tomorrow|today|tonight|minutes?|hours?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|when|at|after|before)\b/i.test(note))) {
      return 'I can keep a short, non-sensitive reminder for the next conversation. I cannot schedule it for a time.';
    }
    const value = note ? this.encrypt({ note, availableAt: this.now() + 30000 }, person._id + ':reminder', await this.encryptionKey()) : null;
    if (!connected()) return RETRY;
    const saved = await this.people.updateOne({
      _id: person._id, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch, memoryEnabled: true
    }, { $set: { reminder: value } });
    if (!saved.matchedCount) return RETRY;
    return cancel ? 'I cleared your reminder.' : 'I saved this as your one reminder for our next conversation.';
  }

  async takeReminder(person, connected) {
    if (!person?.memoryEnabled || !connected() || !['voice', 'both'].includes(person.matchedBy)) return '';
    const row = await this.people.findOne({
      _id: person._id, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch, memoryEnabled: true
    }).select('+reminder').lean();
    if (!row?.reminder || !connected()) return '';
    const { note, availableAt } = this.decrypt(row.reminder, person._id + ':reminder', await this.encryptionKey());
    if (!connected() || availableAt > this.now()) return '';
    const taken = await this.people.updateOne({
      _id: person._id, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch, reminder: row.reminder
    }, { $set: { reminder: null } });
    return taken.matchedCount && connected() ? 'You asked me to remind you to ' + note + '. ' : '';
  }

  async greeting(device, evidence, connected) {
    const safe = device.settings?.reachy?.safeSettings;
    const p = safe?.personality;
    if (!p?.enabled || !p.greetings || !safe.cameraEnabled || !safe.presenceDetectionEnabled
      || !speakingDevice(device) || !device.settings.reachy.conversation?.enabled || !connected()) return null;
    const person = await this.recognize(device, {
      version: evidence?.version, face: evidence?.face, pitch: evidence?.pitch
    }, connected, 'verification');
    if (!person?.personality || person.matchedBy !== 'face' || !connected()) return null;
    const wakeWord = device.supportedWakeWords?.find(word => word.toLowerCase() === person.personality);
    if (!wakeWord) return null;
    const now = this.now();
    for (const [key, expiry] of this.greetings) if (expiry <= now) this.greetings.delete(key);
    if (this.greetings.has(person._id)) return null;
    this.greetings.set(person._id, now + (p.cooldownMinutes || 60) * 60000);
    const salutation = person.personality === 'hey henry' ? 'Good to see you' : 'Hi';
    return { wakeWord, text: salutation + ', ' + person.name + '!' };
  }

  async setPersonality(device, id, phrase) {
    if (typeof phrase !== 'string' || (phrase && (!phrase.startsWith('hey ')
      || !device.supportedWakeWords?.some(word => word.trim().toLowerCase() === phrase)))) {
      throw problem(400, 'Choose an enabled wake phrase.');
    }
    const deviceId = identifier(device);
    const row = await this.people.findOneAndUpdate({ _id: id, deviceId },
      { $set: { personality: phrase } }, { new: true }).lean();
    if (!row) throw problem(404, 'This identity is no longer enrolled.');
    this.audit('personality_changed', deviceId, { personId: id });
    return publicPerson(row);
  }

  async setPermissions(deviceId, id, input) {
    const { role, approverId, doorActions } = input || {};
    if (!['member', 'admin'].includes(role) || !Array.isArray(doorActions)
      || doorActions.length > DOOR_ACTIONS.length || doorActions.some(action => !DOOR_ACTIONS.includes(action))
      || new Set(doorActions).size !== doorActions.length) {
      throw problem(400, 'Choose an identity role and which door requests it can make.');
    }
    if (role === 'member' && (approverId || doorActions.length)) {
      throw problem(400, 'Household member identities cannot request door actions.');
    }
    if (role === 'admin' && (typeof approverId !== 'string' || !/^[0-9a-f]{24}$/i.test(approverId)
      || !await this.users.exists({ ...ACTIVE_ADMINS, _id: approverId }))) {
      throw problem(400, 'Choose an active HomeBrain administrator to approve door requests.');
    }
    const adminUserId = role === 'admin' ? approverId : null;
    const person = await this.people.findOneAndUpdate({ _id: id, deviceId }, {
      $set: { adminUserId, doorActions }, $inc: { permissionEpoch: 1 }
    }, { new: true }).lean();
    if (!person) throw problem(404, 'This identity is no longer enrolled.');
    const step = this.current(this.steps, deviceId);
    if (step?.kind === 'lock' && step.personId === id) this.steps.delete(deviceId);
    if (this.current(this.approvals, deviceId)?.personId === id) this.approvals.delete(deviceId);
    this.audit('permissions_changed', deviceId, { personId: id, role, doorActions });
    return publicPerson(person);
  }

  async invite(device, actorId, input) {
    if (!speakingDevice(device) || device.settings.reachy.safeSettings.cameraEnabled !== true) {
      throw problem(409, 'Enable household recognition, camera, microphone, and wake words first.');
    }
    if (device.settings?.reachy?.capabilities?.includes('household_identity') !== true) {
      throw problem(409, 'Wait for the Reachy identity models to finish loading.');
    }
    const name = typeof input?.name === 'string' ? input.name.trim().normalize('NFKC') : '';
    const role = input?.role;
    if (!namePattern.test(name) || !['member', 'admin'].includes(role)
      || typeof input.memoryEnabled !== 'boolean' || !actorId) throw problem(400, 'Provide a name, role, and memory preference.');
    const deviceId = identifier(device);
    const id = crypto.createHash('sha256').update(`${deviceId}\0${normalize(name)}`).digest('hex');
    if (await this.people.exists({ _id: id })) throw problem(409, 'That person is already enrolled on this Reachy.');
    if (await this.people.countDocuments({ deviceId }) >= LIMIT) throw problem(409, 'This Reachy already has 16 people.');
    const code = String(crypto.randomInt(100000, 1000000));
    const item = this.put(this.invites, deviceId, {
      id, name, code, attempts: ENROLLMENT_ATTEMPTS, samples: [], memoryEnabled: input.memoryEnabled,
      adminUserId: role === 'admin' ? actorId : null
    }, INVITE_MS);
    this.steps.delete(deviceId);
    return { code, expiresAt: item.expiresAt };
  }

  async removePerson(deviceId, id) {
    const removed = await this.people.deleteOne({ _id: id, deviceId });
    if (!removed.deletedCount) throw problem(404, 'This person is no longer enrolled.');
    if (this.current(this.approvals, deviceId)?.personId === id) this.approvals.delete(deviceId);
    this.recent.delete(id);
    if (this.drafts.get(deviceId)?.personId === id) this.drafts.delete(deviceId);
    this.audit('person_removed', deviceId, { personId: id });
  }

  async removeDevice(deviceId) {
    this.invalidate(deviceId);
    await this.people.deleteMany({ deviceId });
  }

  async recognize(device, evidence, connected, policy = 'conversation') {
    const observed = observation(evidence, device?.settings?.reachy?.safeSettings?.cameraEnabled === true);
    if (!observed || !speakingDevice(device) || !connected()) return null;
    const rows = await this.people.find({ deviceId: identifier(device) }).select('+samples').limit(LIMIT).lean();
    if (!rows.length || !connected()) return null;
    const key = await this.encryptionKey();
    return match(observed, rows.map(person => ({
      ...person, samples: this.decrypt(person.samples, `${person._id}:samples`, key)
    })), policy);
  }

  recentHistory(person, scope) {
    const turn = this.current(this.recent, person._id);
    return turn?.scope === scope && turn.enrollmentId === person.enrollmentId
      && turn.memoryEpoch === person.memoryEpoch ? turn.messages : [];
  }

  keepRecentHistory(person, scope, messages) {
    if (!person.memoryEnabled) return;
    if (this.recent.size >= 64) this.recent.delete(this.recent.keys().next().value);
    this.put(this.recent, person._id, {
      scope, deviceId: person.deviceId, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch,
      messages: messages.slice(-4).map(message => ({ ...message, content: message.content.slice(0, 2400) }))
    }, 3 * 60_000);
  }

  async recall(person) {
    if (!person.memoryEnabled) return [];
    const row = await this.people.findOne({ _id: person._id, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch, memoryEnabled: true })
      .select('+notes').lean();
    if (!row?.notes?.length) return [];
    const key = await this.encryptionKey();
    return row.notes.slice(-12).map(note => this.decrypt(note.encrypted, `${person._id}:notes`, key));
  }

  async remember(person, transcript) {
    const value = memoryNote(transcript);
    if (!value || !person.memoryEnabled) return;
    const key = await this.encryptionKey();
    const digest = crypto.createHmac('sha256', key).update(person._id).update('\0').update(normalize(value)).digest('hex');
    const encrypted = this.encrypt(value, `${person._id}:notes`, key);
    await this.people.updateOne({ _id: person._id, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch, memoryEnabled: true, 'notes.digest': { $ne: digest } },
      { $push: { notes: { $each: [{ digest, encrypted }], $slice: -40 } } });
  }

  async memoryIsCurrent(person) {
    return Boolean(await this.people.exists({ _id: person._id, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch }));
  }

  step(deviceId, data, prompt, phrase) {
    const capture = this.put(this.steps, deviceId, { ...data, id: crypto.randomUUID(), phrase }, STEP_MS);
    return { answer: prompt, capture: { id: capture.id } };
  }

  enrollmentStep(deviceId, invite, connected, options = {}) {
    const index = invite.samples.length;
    const { version = 1, digits = index === 0, attempts = ENROLLMENT_ATTEMPTS, reason } = options;
    const naturalSample = version === SIMPLE_ENROLLMENT && !digits;
    const phrase = digits ? invite.code : naturalSample ? '' : this.words();
    const memory = invite.memoryEnabled ? ' I will also remember key things you share.' : '';
    const codePrompt = reason ? 'After the chime, repeat all six digits at your normal pace.'
      : 'After the chime, say the six digits from HomeBrain at your normal pace.';
    let prompt;
    if (digits) {
      const consent = version >= 2 ? 'If you agree to save your face and voice profile, get ready to read your code.'
        : 'If you agree to save your face and voice profile, look straight at me.';
      prompt = (reason ? ENROLLMENT_RETRY[reason] : consent + memory) + ' ' + codePrompt;
    } else if (naturalSample) {
      const instruction = reason ? ENROLLMENT_RETRY[reason] : 'Code accepted. Stand about a foot and a half from my camera.';
      prompt = instruction + ' ' + ENROLLMENT_SPEAK_PROMPT;
    } else {
      const instruction = index === 0 && version === 2
        ? 'Stand about a foot and a half from my camera, by yourself, and look straight at me.' : POSES[index] + '.';
      prompt = [reason && ENROLLMENT_RETRY[reason], instruction, `After the chime, say: ${phrase}.`].filter(Boolean).join(' ');
    }
    const result = this.step(deviceId, { kind: 'enroll', invite, connected, digits, version, attempts }, prompt, phrase);
    if (digits && version >= 2) result.capture.kind = 'enrollment_code';
    if (naturalSample) result.capture.kind = 'enrollment_sample';
    return result;
  }

  retryEnrollment(deviceId, step, connected, reason) {
    const { invite, digits, version } = step;
    if (digits && (reason === 'code' || version === 1) && --invite.attempts <= 0) {
      this.invites.delete(deviceId);
      this.audit('enrollment_attempt_failed', deviceId, { stage: 'code', reason, willRetry: false });
      return reply(version >= 2 ? ENROLLMENT_RETRY.code + ' ' + NEW_CODE : RETRY);
    }
    const attempts = step.attempts - 1;
    const willRetry = version >= 2 && attempts > 0 && connected() && this.current(this.invites, deviceId) === invite;
    this.audit('enrollment_attempt_failed', deviceId, {
      stage: digits ? 'code' : 'sample', sampleIndex: invite.samples.length, reason, willRetry
    });
    if (willRetry) return this.enrollmentStep(deviceId, invite, connected, { version, digits, attempts, reason });
    if (version === 1) return reply(RETRY);
    return reply(ENROLLMENT_RETRY[reason] + ' Say your introduction again to restart enrollment.');
  }

  words() {
    return Array.from({ length: 4 }, () => WORDS[crypto.randomInt(WORDS.length)]).join(' ');
  }

  async turn(device, input, connected) {
    const id = identifier(device);
    if (this.turns.has(id)) return reply('A verification is already in progress.');
    this.turns.add(id);
    try {
      return input?.id ? await this.finish(device, input, connected) : await this.start(device, input, connected);
    } finally {
      this.turns.delete(id);
    }
  }

  async start(device, input, connected) {
    const command = commandFor(input?.text);
    if (!command) return reply('I did not recognize that household request.');
    if (!speakingDevice(device) || !connected()) return reply('Household recognition is unavailable on this Reachy.');
    const deviceId = identifier(device);
    const cameraEnabled = device.settings.reachy.safeSettings.cameraEnabled === true;
    if (this.current(this.steps, deviceId)?.connected()) return reply('A verification is already in progress.');
    if (command.kind === 'enroll') {
      if (!cameraEnabled) return reply('Enable the camera in HomeBrain before enrolling anyone.');
      const invite = this.current(this.invites, deviceId);
      if (!invite || normalize(invite.name) !== normalize(command.name)) {
        return reply('A HomeBrain admin needs to invite this person from Reachy Mini, Household profiles.');
      }
      invite.samples = [];
      const requested = input.enrollmentVersion;
      const version = requested === SIMPLE_ENROLLMENT || requested === 2 ? requested : 1;
      return this.enrollmentStep(deviceId, invite, connected, { version });
    }
    const policy = command.kind === 'lock' ? 'admin' : command.kind === 'purge' ? 'verification' : 'conversation';
    const person = await this.recognize(device, input.evidence, connected, policy);
    if (!connected()) return reply(RETRY);
    if (command.kind === 'identify') return reply(person ? `You're ${person.name}.` : RETRY);
    if (!person || (command.kind === 'lock' && !canRequestDoorAction(person, command.action))) {
      return reply(command.kind === 'lock' ? DENIED : RETRY);
    }
    const door = command.kind === 'lock' ? await this.findDoor(command.name) : null;
    if (command.kind === 'lock' && !door) return reply('Please say lock or unlock followed by one specific door name.');
    if (!connected() || this.current(this.steps, deviceId)?.connected()) return reply(RETRY);
    const phrase = this.words();
    const reason = command.kind === 'purge' ? 'clear your conversation memories' : 'verify your lock request';
    // A face-only purge requires a fresh, prompted head movement as well as the spoken phrase.
    const pose = command.kind === 'purge' && person.matchedBy === 'face' ? {
      pitch: observation(input.evidence, cameraEnabled).pitch, direction: crypto.randomInt(2) === 0 ? -1 : 1
    } : null;
    const instruction = pose ? POSES[pose.direction < 0 ? 1 : 2]
      : command.kind === 'lock' ? 'Look at me' : 'Speak in your usual voice';
    return this.step(deviceId, {
      ...command, connected, door, pose, personId: person._id, enrollmentId: person.enrollmentId,
      permissionEpoch: person.permissionEpoch
    },
      `To ${reason}, ${instruction.toLowerCase()}. After the chime, say these words: ${phrase}.`, phrase);
  }

  async finish(device, input, connected) {
    const deviceId = identifier(device);
    const step = this.current(this.steps, deviceId);
    if (!step || step.id !== input?.id || !step.connected() || !connected() || !speakingDevice(device)) return reply(RETRY);
    this.steps.delete(deviceId);
    const observed = observation(input.evidence, device.settings.reachy.safeSettings.cameraEnabled === true);
    const spoken = typeof input.said === 'string' && input.said.length <= 100 ? normalize(input.said) : '';
    const normalized = step.digits ? spoken.split(' ').map(value => {
      const index = value === 'oh' ? 0 : DIGITS.indexOf(value);
      return index < 0 ? (/^\d{1,6}$/.test(value) ? value : '?') : String(index);
    }).join('') : spoken;
    if (['cancel', 'stop', 'stop listening'].includes(spoken)) return reply('I cancelled the verification.');
    const stillCurrent = () => connected() && step.connected() && step.expiresAt > this.now();
    if (step.kind === 'enroll') {
      if (!device.settings.reachy.safeSettings.cameraEnabled) return reply('Enable the camera and start enrollment again.');
      if (this.current(this.invites, deviceId) !== step.invite) return reply(NEW_CODE);
      const naturalSample = step.version === SIMPLE_ENROLLMENT && !step.digits;
      if (!naturalSample && !same(normalized, step.phrase)) {
        return this.retryEnrollment(deviceId, step, connected, step.digits ? 'code' : 'words');
      }
      if (step.digits && step.version >= 2) {
        return this.enrollmentStep(deviceId, step.invite, connected, { version: step.version, digits: false });
      }
      if (!observed?.face || !observed.voice) {
        return this.retryEnrollment(deviceId, step, connected, !observed?.face ? 'face' : 'voice');
      }
      return this.finishEnrollment(device, step, observed, stillCurrent, connected);
    }
    if (!observed || !same(normalized, step.phrase)) return reply(RETRY);
    const person = await this.recognize(device, input.evidence, stillCurrent, step.kind === 'lock' ? 'admin' : 'verification');
    if (!stillCurrent() || person?._id !== step.personId || person.enrollmentId !== step.enrollmentId) return reply(RETRY);
    if (step.kind === 'purge') {
      if (person.matchedBy === 'face' && (!step.pose || !observed.face
        || (observed.pitch - step.pose.pitch) * step.pose.direction < 0.045)) return reply(RETRY);
      const cleared = await this.people.updateOne({ _id: person._id, deviceId, enrollmentId: person.enrollmentId, memoryEpoch: person.memoryEpoch },
        { $set: { notes: [], reminder: null }, $inc: { memoryEpoch: 1 } });
      if (!cleared.matchedCount) return reply(RETRY);
      this.recent.delete(person._id);
      if (this.drafts.get(deviceId)?.personId === person._id) this.drafts.delete(deviceId);
      this.audit('memory_cleared', deviceId, { personId: person._id });
      return reply(`I cleared your conversation memories, ${person.name}.`);
    }
    if (person.permissionEpoch !== step.permissionEpoch || !canRequestDoorAction(person, step.action)) return reply(DENIED);
    const existing = this.current(this.approvals, deviceId);
    if (existing?.connected()) return reply('There is already a door request waiting for approval.');
    this.put(this.approvals, deviceId, {
      id: crypto.randomUUID(), userId: person.adminUserId, personId: person._id, enrollmentId: person.enrollmentId,
      permissionEpoch: person.permissionEpoch,
      connected: () => step.connected(), personName: person.name, action: step.action,
      doorId: identifier(step.door), doorName: step.door.name
    }, STEP_MS);
    this.audit('lock_requested', deviceId, { personId: person._id, action: step.action, doorId: identifier(step.door) });
    return reply(`I recognized you, ${person.name}. Approve ${step.action} for ${step.door.name} in HomeBrain under Reachy Mini, Household profiles.`);
  }

  async finishEnrollment(device, step, sample, stillCurrent, connected) {
    const deviceId = identifier(device);
    const { invite, version } = step;
    const active = () => this.current(this.invites, deviceId) === invite && stillCurrent();
    if (!active()) return reply(RETRY);
    const front = invite.samples[0];
    const direction = invite.samples.length === 1 ? -1 : 1;
    if (front) {
      if (cosine(sample.face, front.face) < 0.47 || cosine(sample.voice, front.voice) < 0.57) {
        return this.retryEnrollment(deviceId, step, connected, 'identity');
      }
      if ((sample.pitch - front.pitch) * direction < 0.045) {
        return this.retryEnrollment(deviceId, step, connected, 'pose');
      }
    }
    invite.samples.push(sample);
    if (version !== SIMPLE_ENROLLMENT && invite.samples.length < POSES.length) {
      return this.enrollmentStep(deviceId, invite, connected, { version, digits: false });
    }

    const key = await this.encryptionKey(true);
    if (!active()) return reply(RETRY);
    this.invites.delete(deviceId);
    const samples = this.encrypt(invite.samples, `${invite.id}:samples`, key);
    const { id, name, adminUserId, memoryEnabled } = invite;
    // A new profile cannot replace the samples or permissions of an enrolled person.
    await this.people.create({
      _id: id, deviceId, name, adminUserId, memoryEnabled, samples, doorActions: adminUserId ? DOOR_ACTIONS : []
    });
    this.audit('enrolled', deviceId, { personId: id, role: adminUserId ? 'admin' : 'member' });
    return reply(`Thanks, ${name}. I saved your face and voice profile.`);
  }

  async findDoor(name) {
    const target = compact(name).replace(/(?:deadbolt|lock)$/, '');
    if (target.length < 3 || target === 'door') return null;
    const rows = await this.devices.find({ type: 'lock', isActive: { $ne: false } }).select('name room').limit(250).lean();
    const named = rows.filter(door => compact(door.name).replace(/(?:deadbolt|lock)$/, '') === target);
    if (named.length) return named.length === 1 ? named[0] : null;
    const byRoom = rows.filter(door => compact(door.room) === target || compact(door.room) + 'door' === target);
    return byRoom.length === 1 ? byRoom[0] : null;
  }

  async approve(deviceId, id, actorId, approved, control) {
    const item = this.current(this.approvals, deviceId);
    if (!item || item.id !== id || item.userId !== actorId || !item.connected()) {
      throw problem(404, 'This door request expired or belongs to another administrator.');
    }
    if (typeof approved !== 'boolean') throw problem(400, 'Choose whether to approve the door request.');
    if (!approved) {
      this.approvals.delete(deviceId);
      return { message: 'Door request dismissed.' };
    }
    const [device, person, actor, door] = await Promise.all([
      this.robots.findById(deviceId).select('deviceType settings.reachy.safeSettings settings.reachy.privacyFault').lean(),
      this.people.exists({
        _id: item.personId, deviceId, enrollmentId: item.enrollmentId, adminUserId: actorId,
        permissionEpoch: item.permissionEpoch, doorActions: item.action
      }),
      this.users.exists({ ...ACTIVE_ADMINS, _id: actorId }),
      this.devices.findOne({ _id: item.doorId, type: 'lock', isActive: { $ne: false } }).select('name').lean()
    ]);
    if (!speakingDevice(device) || device.settings.reachy.safeSettings.cameraEnabled !== true
      || !person || !actor || door?.name !== item.doorName || !item.connected()
      || this.current(this.approvals, deviceId) !== item) throw problem(409, 'This door request is no longer authorized.');
    this.approvals.delete(deviceId);
    await control(item.doorId, item.action, undefined, { command: {
      source: 'reachy', triggerSource: 'voice', actor: actorId, reason: 'Verified Reachy request approved in HomeBrain'
    } });
    this.audit('lock_approved', deviceId, { personId: item.personId, action: item.action, doorId: item.doorId });
    return { message: `HomeBrain sent the ${item.action} command to ${door.name}.` };
  }
}

module.exports = new ReachyHouseholdService();
module.exports.ReachyHouseholdService = ReachyHouseholdService;
module.exports.commandFor = commandFor;
module.exports.memoryNote = memoryNote;
module.exports.observation = observation;
module.exports.match = match;
module.exports.speakingDevice = speakingDevice;
