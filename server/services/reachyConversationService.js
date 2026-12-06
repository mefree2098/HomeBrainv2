const VoiceDevice = require('../models/VoiceDevice');
const Device = require('../models/Device');
const DeviceGroup = require('../models/DeviceGroup');
const Scene = require('../models/Scene');
const Workflow = require('../models/Workflow');
const UserProfile = require('../models/UserProfile');
const Command = require('../models/ReachyConversationCommand');
const deviceService = require('./deviceService');
const sceneService = require('./sceneService');
const workflowService = require('./workflowService');
const eventStreamService = require('./eventStreamService');
const elevenLabsService = require('./elevenLabsService');
const voiceAcknowledgmentService = require('./voiceAcknowledgmentService');
const { createSafetyPolicy, id, normal } = require('./appleHome/catalog');
const { SiriCommandService, controlLightTargets, problem } = require('./siriCommandService');
const { matchingTargets } = require('./reachyTargetMatching');
const localModel = require('./reachyLocalModelService');
const weatherService = require('./weatherService');
const latestAnswers = new Map();

const lightActions = new Set(['turn_on', 'turn_off', 'set_brightness']);
const actions = {
  device: lightActions,
  room: lightActions,
  scene: new Set(['activate']),
  workflow: new Set(['run'])
};
const text = value => typeof value === 'string' ? value.trim() : '';
const settingsFor = device => device.settings?.reachy?.conversation || {};

async function loadTargets() {
  const [devices, safetyDevices, scenes, workflows, groups] = await Promise.all([
    deviceService.getAllDevices({}, { compactInventory: true }),
    Device.find({}).select('_id type groups properties').lean(),
    Scene.find({}).lean(),
    Workflow.find({ enabled: true }).lean(),
    DeviceGroup.find({}).lean()
  ]);
  return buildTargets({ devices, safetyDevices, scenes, workflows, groups });
}

function buildTargets(inventory) {
  const safety = createSafetyPolicy(inventory);
  const targets = [];
  const rooms = new Map();
  for (const device of inventory.devices) {
    if (!id(device) || !text(device.name) || !['light', 'switch'].includes(device.type) || !safety.safeDevice(device)) continue;
    const supported = ['turn_on', 'turn_off'];
    const brightness = deviceService.supportsBrightnessControl(device);
    if (brightness) supported.push('set_brightness');
    targets.push({
      kind: 'device', id: id(device), name: device.name, room: device.room || '',
      type: device.type, online: device.isOnline !== false,
      on: typeof device.status === 'boolean' ? device.status : null,
      ...(brightness && Number.isFinite(device.brightness) ? { brightness: device.brightness } : {}),
      actions: supported
    });
    const roomId = normal(device.room);
    if (device.type === 'light' && roomId && roomId !== 'unassigned') {
      const room = rooms.get(roomId) || {
        kind: 'room', id: roomId, room: text(device.room), name: `${text(device.room)} lights`,
        members: [], actions: [...lightActions]
      };
      room.members.push(id(device));
      if (!brightness) room.actions = ['turn_on', 'turn_off'];
      rooms.set(roomId, room);
    }
  }
  for (const scene of inventory.scenes) {
    if (!safety.sceneSafe(id(scene))) continue;
    targets.push({ kind: 'scene', id: id(scene), name: scene.name, room: scene.room || '', actions: ['activate'] });
  }
  for (const workflow of inventory.workflows) {
    if (!safety.workflowSafe(id(workflow))) continue;
    targets.push({
      kind: 'workflow', id: id(workflow), name: workflow.name, room: workflow.room || '',
      aliases: (workflow.voiceAliases || []).filter(alias => typeof alias === 'string').slice(0, 30), actions: ['run']
    });
  }
  return [...targets, ...rooms.values()].filter(target => target.id && text(target.name))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function publicTarget({ id: _id, aliases: _aliases, members: _members, ...target }) {
  return target;
}

async function execute(command, selected) {
  const targets = await loadTargets();
  const target = targets.find(entry => entry.kind === selected.kind && entry.id === selected.id);
  if (!target?.actions.includes(command.action)) {
    return { state: 'failed', message: 'That action is no longer available to Reachy.' };
  }
  const context = { source: 'reachy_conversation', actor: command.accountId, reason: 'Reachy Conversation tool' };
  if (target.kind === 'room') {
    const members = new Set(target.members);
    if (selected.members.length !== members.size || !selected.members.every(deviceId => members.has(deviceId))) {
      return { state: 'failed', message: `The lights assigned to ${target.room} changed. Ask again for the updated room.` };
    }
    const lights = targets.filter(entry => entry.kind === 'device' && members.has(entry.id));
    const { state, message } = await controlLightTargets(lights, command, target, context, deviceService.controlDevice.bind(deviceService));
    return { state, message };
  }
  if (target.kind === 'device') {
    await deviceService.controlDevice(target.id, command.action, command.brightness, { command: context });
    const verb = command.action === 'turn_on' ? 'Turned on' : command.action === 'turn_off' ? 'Turned off'
      : `Set brightness to ${command.brightness} percent for`;
    return { state: 'completed', message: `${verb} ${target.name}.` };
  }
  const result = target.kind === 'scene'
    ? await sceneService.activateScene(target.id, { waitForCompletion: true, command: context })
    : await workflowService.executeWorkflow(target.id, {
      triggerType: 'manual', triggerSource: context.source, context: { commandContext: context }
    });
  const succeeded = target.kind === 'scene'
    ? result.status === 'success' && !result.actionResults?.some(action => action.success === false || action.status === 'failed')
    : result.success === true;
  return succeeded
    ? { state: 'completed', message: `${target.kind === 'scene' ? 'Activated' : 'Finished'} ${target.name}.` }
    : { state: 'failed', message: `HomeBrain could not complete ${target.name}.` };
}

const commandKey = (deviceId, requestId) => `${deviceId}:${requestId}`;
let expiryIndex;
const runner = new SiriCommandService({
  actions,
  loadTargets,
  executeCommand: execute,
  store: {
    async create({ userId, ...record }) {
      expiryIndex ||= Command.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
        .catch(error => { expiryIndex = undefined; throw error; });
      await expiryIndex;
      // MongoDB's unique _id enforces deduplication even with autoIndex disabled.
      return Command.create({ _id: commandKey(userId, record.requestId), ...record });
    },
    get: (deviceId, requestId) => Command.findById(commandKey(deviceId, requestId)).lean(),
    update: (deviceId, requestId, fields) => Command.updateOne({ _id: commandKey(deviceId, requestId) }, { $set: fields })
  }
});

async function saveSettings(device, input) {
  const current = settingsFor(device);
  const next = await localModel.prepareSettings(current, input);
  if (next.realtimeVoiceProfileId && next.realtimeVoiceProfileId !== current.realtimeVoiceProfileId
    && !await findRealtimeVoice(next.realtimeVoiceProfileId)) {
    throw problem(400, 'Choose an active HomeBrain profile with a saved ElevenLabs voice.');
  }
  const result = await VoiceDevice.updateOne({ _id: device._id, deviceType: 'robot' },
    { $set: { 'settings.reachy.conversation': next } });
  if (!result.matchedCount) throw problem(404, 'Reachy Mini not found.');
  return localModel.publicSettings(next);
}

async function findRealtimeVoice(profileId) {
  if (!profileId) return '';
  const profile = await UserProfile.findById(profileId).select('voiceId active').lean();
  return profile?.active === true ? text(profile.voiceId) : '';
}

async function streamReply(device, input, signal) {
  const settings = settingsFor(device);
  if (settings.enabled !== true || !settings.realtimeVoiceProfileId) {
    throw problem(403, 'ElevenLabs voice is disabled for this Reachy.');
  }
  const reply = text(input?.text);
  if (!reply || reply.length > 2400) throw problem(400, 'Provide reply text of up to 2,400 characters.');
  let voiceId;
  if (input.wakeWord === undefined) {
    voiceId = await findRealtimeVoice(settings.realtimeVoiceProfileId);
  } else {
    const wakeWord = text(input.wakeWord).toLowerCase();
    const safeSettings = device.settings?.reachy?.safeSettings;
    if (!wakeWord.startsWith('hey ')
      || !device.supportedWakeWords?.some(phrase => text(phrase).toLowerCase() === wakeWord)
      || safeSettings?.wakeWordEnabled === false || safeSettings?.microphoneEnabled === false) {
      throw problem(403, 'This wake phrase is disabled for this Reachy.');
    }
    const profile = await voiceAcknowledgmentService.resolveProfileForWakeWord(wakeWord);
    voiceId = text(profile?.voiceId);
  }
  if (!voiceId) throw problem(503, 'The selected HomeBrain profile has no active ElevenLabs voice.');
  return elevenLabsService.streamRealtimeSpeech(reply, voiceId, { signal });
}

function nativeTools(device) {
  return [{
    spec: {
      type: 'function',
      function: {
        name: 'homebrain_list',
        description: 'Look up eligible HomeBrain devices, scenes, or workflows. This only reads their status and names.',
        parameters: {
          type: 'object', additionalProperties: false,
          properties: {
            kind: { type: 'string', enum: ['device', 'scene', 'workflow'] },
            name: { type: 'string', maxLength: 120 },
            room: { type: 'string', maxLength: 120 },
            onOnly: { type: 'boolean' }
          }
        }
      }
    },
    run: query => invoke(device, { ...query, operation: 'list' })
  }, {
    spec: {
      type: 'function',
      function: {
        name: 'homebrain_weather',
        description: 'Read current conditions, forecast, and local time zone for the robot’s saved HomeBrain home. ' +
          'Use for local weather or weather-dependent advice. This tool covers the saved home only.',
        parameters: { type: 'object', additionalProperties: false, properties: {} }
      }
    },
    run: () => weatherService.fetchHomeVoiceWeather()
  }];
}

function latestAnswer(device) {
  const answer = latestAnswers.get(id(device));
  if (answer?.expires > Date.now()) return answer.result;
  latestAnswers.delete(id(device));
  return null;
}

async function invoke(device, input, options = {}) {
  const settings = settingsFor(device);
  if (settings.enabled !== true) throw problem(403, 'Conversation tools are disabled for this Reachy.');
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['operation', 'kind', 'name', 'room', 'onOnly', 'brightness', 'question', 'requestId'].includes(key))
    || ['name', 'room'].some(key => input[key] !== undefined && (typeof input[key] !== 'string' || input[key].length > 120))
    || (input.kind !== undefined && !['device', 'scene', 'workflow'].includes(input.kind))
    || (input.onOnly !== undefined && typeof input.onOnly !== 'boolean')) {
    throw problem(400, 'Invalid Conversation tool request.');
  }
  const operation = input.operation;
  let output;
  if (operation === 'ask') {
    const wakeWord = text(options.wakeWord).toLowerCase();
    const safeSettings = device.settings?.reachy?.safeSettings;
    if (options.wakeWord !== undefined && (!wakeWord.startsWith('hey ')
      || !device.supportedWakeWords?.some(phrase => text(phrase).toLowerCase() === wakeWord)
      || safeSettings?.wakeWordEnabled === false || safeSettings?.microphoneEnabled === false)) {
      throw problem(403, 'This wake phrase is disabled for this Reachy.');
    }
    const previous = latestAnswers.get(id(device));
    const modelScope = String(settings.address || '') + '\0' + String(settings.model || '');
    const history = wakeWord && previous?.wakeWord === wakeWord && previous.modelScope === modelScope
      && previous.contextUntil > Date.now() ? previous.history : [];
    output = await localModel.answerQuestion(input.question, settings, {
      ...options, history, voice: true, registeredTools: nativeTools(device)
    });
    if (output.modelConfigured && !options.signal?.aborted) {
      if (latestAnswers.size >= 64) latestAnswers.delete(latestAnswers.keys().next().value);
      latestAnswers.set(id(device), {
        expires: Date.now() + 30 * 60 * 1000,
        contextUntil: Date.now() + 3 * 60 * 1000,
        wakeWord,
        modelScope,
        history: [...history, { role: 'user', content: text(input.question) },
          { role: 'assistant', content: text(output.answer) }].slice(-4),
        result: {
          recordedAt: new Date().toISOString(), answer: output.answer,
          sources: output.sources || [], research: output.research, metrics: output.metrics
        }
      });
    }
  } else if (operation === 'command_status') {
    output = await runner.get(device, input.requestId);
  } else if (operation === 'list') {
    const matches = matchingTargets(await loadTargets(), input);
    output = { count: matches.length, targets: matches.slice(0, 30).map(publicTarget) };
  } else {
    if (!text(input.name) || !Object.hasOwn(actions, input.kind) || !actions[input.kind].has(operation)) {
      throw problem(400, 'Select a supported action and a named HomeBrain target.');
    }
    const matches = matchingTargets(await loadTargets(), { ...input, onOnly: false });
    if (matches.length !== 1) {
      return {
        success: false,
        message: matches.length ? 'Several targets match. Use the conversation context or ask which one the user means.'
          : 'No HomeBrain target clearly matches. Look up the room or ask the user for a detail.',
        targets: matches.slice(0, 8).map(publicTarget)
      };
    }
    if (!matches[0].actions.includes(operation)) throw problem(400, 'That target does not support this action.');
    output = await runner.start(device, {
      accountId: id(device), requestId: input.requestId, kind: matches[0].kind,
      targetId: matches[0].id, action: operation, brightness: input.brightness
    });
  }
  void eventStreamService.publishSafe({
    type: 'reachy.conversation_tool', source: 'reachy', category: 'robot',
    payload: { deviceId: id(device), operation, kind: input.kind || null, count: output.count ?? null, state: output.state || null }
  });
  return output;
}

module.exports = { settingsFor, saveSettings, invoke, buildTargets, matchingTargets, streamReply, nativeTools, latestAnswer };
