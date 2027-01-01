const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const http = require('node:http');
const test = require('node:test');
const Device = require('../models/Device');
const DeviceGroup = require('../models/DeviceGroup');
const Scene = require('../models/Scene');
const Workflow = require('../models/Workflow');
const VoiceDevice = require('../models/VoiceDevice');
const Receipt = require('../models/ReachyConversationCommand');
const devices = require('../services/deviceService');
const events = require('../services/eventStreamService');
const localModel = require('../services/reachyLocalModelService');
const conversation = require('../services/reachyConversationService');
const household = require('../services/reachyHouseholdService');
const credentials = require('../services/workflowCredentialService');
const acknowledgments = require('../services/voiceAcknowledgmentService');
const elevenLabs = require('../services/elevenLabsService');
const settingsService = require('../services/settingsService');
const weatherService = require('../services/weatherService');
const omlxSettings = require('../services/omlxSettings');
const reachyMiniService = require('../services/reachyMiniService');
const snapshots = require('../services/reachySnapshotService');
const indoorClimate = require('../services/indoorClimateService');

test('real-time speech uses the active voice for an enrolled full wake phrase', async (t) => {
  const device = {
    supportedWakeWords: ['Hey Anna', 'Hey Henry'],
    settings: { reachy: {
      conversation: { enabled: true, realtimeVoiceProfileId: 'paired-profile' },
      safeSettings: { wakeWordEnabled: true, microphoneEnabled: true }
    } }
  };
  const voices = { 'hey anna': 'anna-voice', 'hey henry': 'henry-voice' };
  t.mock.method(acknowledgments, 'resolveProfileForWakeWord', async wakeWord => ({ voiceId: voices[wakeWord] }));
  const stream = t.mock.method(elevenLabs, 'streamRealtimeSpeech', () => {});

  for (const wakeWord of ['Hey Anna', 'Hey Henry']) {
    await conversation.streamReply(device, {
      text: '*Tilts head slightly and moves antennas* Hello. Move antennas slightly. (wiggles antennas)', wakeWord
    });
  }
  assert.deepEqual(stream.mock.calls.map(call => call.arguments[1]), ['anna-voice', 'henry-voice']);
  assert.deepEqual(stream.mock.calls.map(call => call.arguments[0]), ['Hello.', 'Hello.']);

  await conversation.streamReply(device, { text: '<|tool_call>call:fake_move{force:10}', wakeWord: 'hey anna' });
  assert.equal(stream.mock.calls.at(-1).arguments[0], 'Could you ask me again?');

  await assert.rejects(conversation.streamReply(device, { text: 'Hello.', wakeWord: 'Anna' }), { status: 403 });
  await assert.rejects(conversation.streamReply(device, { text: 'Hello.', wakeWord: 'Hey Hannah' }), { status: 403 });
  device.settings.reachy.safeSettings.wakeWordEnabled = false;
  await assert.rejects(conversation.streamReply(device, { text: 'Hello.', wakeWord: 'Hey Henry' }), { status: 403 });
  assert.equal(stream.mock.callCount(), 3);
});

test('saved wake personalities follow the confirmed wake phrase and its conversation history', async (t) => {
  const device = {
    _id: 'voice-context-fixture', supportedWakeWords: ['Hey Anna', 'Hey Henry'],
    settings: { reachy: { conversation: {
      enabled: true, address: 'http://127.0.0.1:8000', model: 'fixture', systemPrompt: 'Default tone.',
      wakeWordPrompts: { 'hey anna': 'Anna tone.', 'hey henry': 'Henry tone.' }
    } } }
  };
  const answer = t.mock.method(localModel, 'answerQuestion', async question => ({ modelConfigured: true, answer: 'About ' + question }));
  await conversation.invoke(device, { operation: 'ask', question: 'Quartz' }, { wakeWord: 'Hey Anna' });
  await conversation.invoke(device, { operation: 'ask', question: 'Where is it found?' }, { wakeWord: 'Hey Anna' });
  await conversation.invoke(device, { operation: 'ask', question: 'What were we discussing?' }, { wakeWord: ' HEY HENRY ' });
  assert.deepEqual(answer.mock.calls.map(call => call.arguments[1].systemPrompt), [
    'Anna tone.', 'Anna tone.', 'Henry tone.'
  ]);
  assert.deepEqual(answer.mock.calls[1].arguments[2].history, [
    { role: 'user', content: 'Quartz' }, { role: 'assistant', content: 'About Quartz' }
  ]);
  assert.deepEqual(answer.mock.calls[2].arguments[2].history, []);

  delete device.settings.reachy.conversation.wakeWordPrompts['hey henry'];
  await conversation.invoke(device, { operation: 'ask', question: 'Tell me more.' }, { wakeWord: 'Hey Henry' });
  await conversation.invoke(device, { operation: 'ask', question: 'Hello.' });
  assert.deepEqual(answer.mock.calls.slice(3).map(call => call.arguments[1].systemPrompt), ['Default tone.', 'Default tone.']);
  assert.deepEqual(answer.mock.calls[3].arguments[2].history, []);
  await assert.rejects(conversation.invoke(device, { operation: 'ask', question: 'Hello.' }, { wakeWord: 'Hey Hannah' }), { status: 403 });
});

test('the configured model receives the current speaker on each turn of a shared conversation', async (t) => {
  const device = {
    _id: 'shared-conversation', supportedWakeWords: ['Hey Anna'],
    settings: { reachy: { safeSettings: { identityEnabled: true }, conversation: { enabled: true } } }
  };
  const people = ['Matt', 'Riley', 'Avery'].map((name, index) => ({
    _id: 'shared-' + index, name, deviceId: device._id, memoryEnabled: true, enrollmentId: 'first', memoryEpoch: 0
  }));
  t.mock.method(household, 'recognize', async (_device, evidence) => people[evidence?.index]);
  t.mock.method(household, 'recall', async person => [`${person.name} prefers short answers`]);
  t.mock.method(household, 'memoryIsCurrent', async () => true);
  t.mock.method(household, 'remember', async () => {});
  const answered = t.mock.method(localModel, 'answerQuestion', async question => ({
    modelConfigured: true, answer: `Reply to ${question}`
  }));

  for (const [index, question] of ['Tell me about owls', 'Hello there', 'What causes thunder?', 'Tell me more'].entries()) {
    await conversation.invoke(device, { operation: 'ask', question }, {
      wakeWord: 'Hey Anna', authorizeIdentity: () => true, evidence: { index: index % 3 }
    });
    const payload = answered.mock.calls.at(-1).arguments[2];
    const name = people[index % 3].name;
    assert.match(payload.bodyPrompt, new RegExp(`The current speaker is "${name}"`));
    for (const other of people.filter(person => person.name !== name)) assert.ok(!payload.bodyPrompt.includes(other.name));
    assert.equal(payload.bodyPrompt.includes(`${name} prefers short answers`), true);
    if (index < 3) assert.deepEqual(payload.history, []);
    else assert.equal(payload.history[0].content, 'Tell me about owls');
  }
  await conversation.invoke(device, { operation: 'ask', question: 'Hello again' }, {
    wakeWord: 'Hey Anna', authorizeIdentity: () => true
  });
  assert.doesNotMatch(answered.mock.calls.at(-1).arguments[2].bodyPrompt, /The current speaker is/);
  assert.deepEqual(answered.mock.calls.at(-1).arguments[2].history, []);
  assert.equal(conversation.latestAnswer(device), null);
  household.invalidate(device._id);
});

test('wake personality settings preserve the default and validate enrolled phrases', async (t) => {
  const device = {
    _id: 'personality-settings-fixture', supportedWakeWords: ['Hey Anna', 'Hey Henry'],
    settings: { reachy: { conversation: { enabled: true, systemPrompt: 'Existing default.' } } }
  };
  const update = t.mock.method(VoiceDevice, 'updateOne', async (_filter, change) => {
    device.settings.reachy.conversation = change.$set['settings.reachy.conversation'];
    return { matchedCount: 1 };
  });
  const saved = await conversation.saveSettings(device, { wakeWordPrompts: {
    'HEY ANNA': ' Warm and approachable. ', 'Hey Henry': ' Direct and concise. '
  } });
  assert.equal(saved.systemPrompt, 'Existing default.');
  assert.deepEqual(saved.wakeWordPrompts, {
    'hey anna': 'Warm and approachable.', 'hey henry': 'Direct and concise.'
  });
  assert.deepEqual(
    (await conversation.saveSettings(device, { systemPrompt: 'Updated default.' })).wakeWordPrompts,
    saved.wakeWordPrompts
  );
  const cleared = await conversation.saveSettings(device, { wakeWordPrompts: { 'Hey Henry': '' } });
  assert.deepEqual(cleared.wakeWordPrompts, { 'hey anna': 'Warm and approachable.' });
  assert.equal(cleared.systemPrompt, 'Updated default.');
  for (const wakeWordPrompts of [
    ['Not a phrase map'], { 'Hey Hannah': 'Unknown.' }, { 'Hey Anna': 'a'.repeat(4001) },
    { 'Hey Anna': 'One.', 'hey anna': 'Two.' }
  ]) {
    await assert.rejects(conversation.saveSettings(device, { wakeWordPrompts }), { status: 400 });
  }
  assert.equal(update.mock.callCount(), 3);
});

test('a paired movement turn grounds the local model and actuates only the current robot once', async (t) => {
  const device = {
    _id: 'embodied-voice-fixture',
    supportedWakeWords: ['Hey Anna', 'Hey Henry'],
    settings: { registered: true, reachy: {
      sdkVersion: '1.15.1', daemonVersion: '1.15.1',
      state: { motorMode: 'enabled', awake: true },
      capabilityMetadata: { actions: ['play_move', 'look', 'set_antennas', 'set_body_yaw'] },
      conversation: {
        enabled: true, provider: 'omlx', address: 'http://127.0.0.1:8000',
        model: 'fixture', systemPrompt: 'Speak warmly.', wakeWordPrompts: { 'hey henry': 'Use dry humor.' }
      }
    } }
  };
  const question = 'Could you nod your head once, please?';
  t.mock.method(reachyMiniService, 'isConnected', () => true);
  t.mock.method(reachyMiniService, 'getRobot', async () => device);
  t.mock.method(events, 'publishSafe', async () => {});
  const dispatch = t.mock.method(reachyMiniService, 'dispatchCommand', async (_id, _command, _parameters, options) => {
    assert.equal(options.authorizeExecution(), true);
    assert.equal(options.awaitTerminal, true);
    return { status: 'completed' };
  });
  const toolName = 'homebrain_reachy_motion';
  const call = (id, move) => ({ id, function: { name: toolName, arguments: JSON.stringify({ move }) } });
  const chat = t.mock.fn(async (messages, _settings, _capabilities, options) => {
    if (options.toolChoice?.function?.name === toolName) {
      assert.deepEqual(options.tools.map(tool => tool.function.name), [toolName]);
      return { message: { tool_calls: [call('first', 'nod'), call('second', 'shake_head')] } };
    }
    return { message: { content: 'I nodded.' } };
  });
  const connection = {
    provider: { chat },
    settings: { ...omlxSettings.settingsFor({ webSearchMode: 'always' }), model: 'fixture', systemPrompt: 'Speak warmly.' },
    capabilities: {
      models: [{ id: 'fixture', chat: true }],
      capabilities: { search: { state: 'available' } }, mcp: { tools: [] }
    }
  };
  const options = { wakeWord: 'Hey Henry', connection, authorizeMotion: () => true };
  const reply = await conversation.invoke(device, { operation: 'ask', question }, options);
  assert.equal(reply.answer, 'I nodded.');
  assert.equal(dispatch.mock.callCount(), 1);
  assert.deepEqual(dispatch.mock.calls[0].arguments.slice(0, 3), [device._id, 'play_move', { move: 'nod' }]);
  const messages = chat.mock.calls[0].arguments[0];
  assert.match(messages[0].content, /physical Reachy Mini Wireless/);
  assert.match(messages[0].content, /camera.*four-microphone array.*speaker/);
  assert.match(messages[0].content, /head directions left, right/);
  assert.match(messages[0].content, /daemon 1\.15\.1, SDK 1\.15\.1/);
  assert.match(messages[0].content, /active wake voice name for this turn is "Henry"/);
  assert.match(messages[0].content, /Use dry humor\./);
  assert.doesNotMatch(messages[0].content, /Speak warmly\./);
  assert.match(chat.mock.calls[1].arguments[0].find(message => message.tool_call_id === 'first').content, /completed/);
  assert.equal(device.settings.reachy.conversation.systemPrompt, 'Speak warmly.');

  const refused = await conversation.invoke(device, { operation: 'ask', question }, { ...options, authorizeMotion: () => false });
  assert.match(refused.answer, /couldn't confirm that movement/);
  assert.equal(dispatch.mock.callCount(), 1);

  device.settings.reachy.state.motorMode = 'disabled';
  const disabled = await conversation.invoke(device, { operation: 'ask', question }, options);
  assert.match(disabled.answer, /motors need to be enabled/);
  assert.equal(dispatch.mock.callCount(), 1);

  const normal = t.mock.method(localModel, 'answerQuestion', async () => ({ modelConfigured: true, answer: 'The base can swivel.' }));
  await conversation.invoke(device, { operation: 'ask', question: 'How do you nod your head?' }, options);
  await conversation.invoke(device, { operation: 'ask', question }, { wakeWord: 'Hey Henry' });
  for (const { arguments: [, , request] } of normal.mock.calls) {
    assert.equal(request.motionTool, undefined);
    assert.match(request.bodyPrompt, /physical Reachy Mini Wireless/);
  }
  assert.match(conversation.previewBodyPrompt(device), /This is the HomeBrain preview/);
  assert.equal(dispatch.mock.callCount(), 1);
});

test('an explicit head tilt and antenna request runs the bounded pose without a model', async (t) => {
  const device = {
    _id: 'reachy-tilt-fixture', supportedWakeWords: ['Hey Anna'],
    settings: { registered: true, reachy: {
      state: { motorMode: 'enabled', awake: true },
      capabilityMetadata: { actions: ['play_emotion'] },
      conversation: { enabled: true }
    } }
  };
  t.mock.method(reachyMiniService, 'isConnected', () => true);
  t.mock.method(reachyMiniService, 'getRobot', async () => device);
  t.mock.method(events, 'publishSafe', async () => {});
  const dispatch = t.mock.method(reachyMiniService, 'dispatchCommand', async () => ({ status: 'completed' }));
  const model = t.mock.method(localModel, 'answerQuestion', async () => ({
    modelConfigured: true, answer: 'I can do a curious pose.'
  }));
  const input = { operation: 'ask', question: 'Hey Anna, could you tilt your head slightly and move your antennas?' };
  const options = { wakeWord: 'Hey Anna', authorizeMotion: () => true };

  assert.equal((await conversation.invoke(device, input, options)).answer, 'There you go.');
  assert.equal(model.mock.callCount(), 0);
  assert.equal(dispatch.mock.callCount(), 1);
  assert.deepEqual(dispatch.mock.calls[0].arguments.slice(0, 3), [device._id, 'play_emotion', { emotion: 'curious' }]);
  assert.equal(dispatch.mock.calls[0].arguments[3].awaitTerminal, true);

  assert.match((await conversation.invoke(device, input, { ...options, authorizeMotion: () => false })).answer, /couldn't confirm/);
  await conversation.invoke(device, { ...input, question: 'How can you tilt your head and move your antennas?' }, options);
  await conversation.invoke(device, input, { wakeWord: options.wakeWord });
  assert.equal(dispatch.mock.callCount(), 1);
  assert.equal(model.mock.callCount(), 2);
});

test('a live opted-in conversation can play one expression and speaks only the dialogue', async (t) => {
  const device = {
    _id: 'reachy-expression-fixture', supportedWakeWords: ['Hey Anna'],
    settings: { registered: true, reachy: {
      state: { motorMode: 'enabled', awake: true },
      safeSettings: { idleMotionEnabled: true },
      capabilityMetadata: { actions: ['play_emotion'] },
      conversation: {
        enabled: true, provider: 'omlx', address: 'http://127.0.0.1:8000', model: 'fixture'
      }
    } }
  };
  t.mock.method(reachyMiniService, 'isConnected', () => true);
  t.mock.method(reachyMiniService, 'getRobot', async () => device);
  t.mock.method(events, 'publishSafe', async () => {});
  const dispatch = t.mock.method(reachyMiniService, 'dispatchCommand', async () => ({ status: 'completed' }));
  const toolName = 'homebrain_reachy_expression';
  const call = emotion => ({ function: { name: toolName, arguments: JSON.stringify({ emotion }) } });
  const chat = t.mock.fn(async (messages, _settings, _capabilities, options) => {
    const tool = options.tools.find(tool => tool.function.name === toolName);
    if (tool && !messages.some(message => message.role === 'tool')) {
      assert.match(messages[0].content, /only the words you would say aloud/);
      return { message: { tool_calls: [call('curious'), call('happy')] } };
    }
    return { message: {
      content: 'Tilt head slightly and move antennas. <|tool_call>call:fake_move{}<tool_call|> How interesting (tell me more)!'
    } };
  });
  const connection = {
    provider: { chat },
    settings: { ...omlxSettings.settingsFor({ webSearchMode: 'disabled' }), model: 'fixture' },
    capabilities: { models: [{ id: 'fixture', chat: true }], capabilities: { search: { state: 'available' } }, mcp: { tools: [] } }
  };
  const input = { operation: 'ask', question: 'I brought you a surprise!' };
  const options = { wakeWord: 'Hey Anna', connection, authorizeMotion: () => true };

  assert.equal((await conversation.invoke(device, input, options)).answer, 'How interesting (tell me more)!');
  assert.equal(dispatch.mock.callCount(), 1);
  assert.deepEqual(dispatch.mock.calls[0].arguments.slice(0, 3), [device._id, 'play_emotion', { emotion: 'curious' }]);

  await conversation.invoke(device, input, { wakeWord: options.wakeWord, connection });
  device.settings.reachy.safeSettings.idleMotionEnabled = false;
  await conversation.invoke(device, input, options);
  assert.equal(dispatch.mock.callCount(), 1);
  assert(chat.mock.calls.slice(2).every(call => call.arguments[3].tools.every(tool => tool.function.name !== toolName)));
});

test('a camera question uses one authorized snapshot and the loaded vision model', async (t) => {
  const deviceId = 'camera-conversation-fixture';
  const device = {
    _id: deviceId,
    supportedWakeWords: ['Hey Anna'],
    settings: { reachy: {
      conversation: {
        enabled: true, provider: 'omlx', model: 'gemma-text', systemPrompt: 'Be warm.',
        wakeWordPrompts: { 'hey anna': 'Describe things whimsically.' }
      },
      safeSettings: { cameraEnabled: true, snapshotEnabled: true, visionMode: 'on_demand' }
    } }
  };
  const snapshotId = randomUUID();
  const jpeg = Buffer.from('camera command fixture');
  const chat = t.mock.fn(async () => ({ message: { content: 'I can see a lamp.' } }));
  t.mock.method(localModel, 'nativeConnection', async () => ({
    provider: { chat },
    settings: { model: 'gemma-text', generation: { maxTokens: 1024, thinking: true } },
    capabilities: {
      chatFields: ['chat_template_kwargs', 'thinking_budget'],
      models: [
        { id: 'gemma-text', chat: true, vision: false, loaded: true },
        { id: 'unloaded-vision', chat: true, vision: true, loaded: false },
        { id: 'gemma-vision', chat: true, vision: true, loaded: true, thinking: false }
      ]
    }
  }));
  const capture = t.mock.method(reachyMiniService, 'dispatchCommand', async (_device, _command, _params, options) => {
    assert.equal(options.authorizeExecution(), true);
    return { commandId: snapshotId };
  });
  t.mock.method(reachyMiniService, 'getRobot', async () => device);
  const take = t.mock.method(snapshots, 'take', async () => ({ buffer: jpeg }));
  const remove = t.mock.method(snapshots, 'remove', async () => {});
  const textAnswer = t.mock.method(localModel, 'answerQuestion', async () => ({ modelConfigured: true, answer: 'Text answer.' }));
  const event = t.mock.method(events, 'publishSafe', async () => {});

  const result = await conversation.invoke(device, { operation: 'ask', question: 'What can you see right now?' }, {
    wakeWord: 'Hey Anna'
  });
  assert.deepEqual(result, { modelConfigured: true, answer: 'I can see a lamp.', vision: { model: 'gemma-vision' } });
  assert.equal(capture.mock.callCount(), 1);
  assert.deepEqual(capture.mock.calls[0].arguments.slice(0, 3), [deviceId, 'snapshot', { quality: 80 }]);
  assert.equal(capture.mock.calls[0].arguments[3].awaitTerminal, true);
  assert.deepEqual(take.mock.calls[0].arguments, [deviceId, snapshotId]);
  assert.deepEqual(remove.mock.calls[0].arguments, [snapshotId]);
  const [messages, modelSettings, , options] = chat.mock.calls[0].arguments;
  assert.match(messages[0].content, /physical Reachy Mini Wireless/);
  assert.match(messages[0].content, /Describe things whimsically\./);
  assert.doesNotMatch(messages[0].content, /Be warm\./);
  assert.deepEqual(messages[1].content[0], { type: 'text', text: 'What can you see right now?' });
  assert.equal(messages[1].content[1].image_url.url, 'data:image/jpeg;base64,' + jpeg.toString('base64'));
  assert.equal(options.stream, undefined);
  assert.equal(modelSettings.model, 'gemma-vision');
  assert.deepEqual(modelSettings.generation, { maxTokens: 512, thinking: true, thinkingBudget: 48 });
  assert.equal(device.settings.reachy.conversation.model, 'gemma-text');

  const textQuestions = [
    'What can you see on this website?',
    'Could you tell me what you are seeing on your screen?',
    'Can you see that the lights are off?',
    'Can you see if it will rain later?',
    'What am I holding in my portfolio?'
  ];
  for (const question of textQuestions) {
    await conversation.invoke(device, { operation: 'ask', question });
  }
  assert.equal(textAnswer.mock.callCount(), textQuestions.length);
  assert.equal(capture.mock.callCount(), 1);
  assert.equal(event.mock.calls[0].arguments[0].payload.answerMode, 'camera');
  assert.equal(event.mock.calls[1].arguments[0].payload.answerMode, 'text');

  capture.mock.mockImplementationOnce(async () => {
    await snapshots.removeDevice(deviceId);
    return { commandId: snapshotId };
  });
  const revoked = await conversation.invoke(device, { operation: 'ask', question: 'Can you see me?' });
  assert.match(revoked.answer, /needs on-demand vision/);
  assert.equal(take.mock.callCount(), 1);
  assert.equal(chat.mock.callCount(), 1);

  device.settings.reachy.safeSettings.visionMode = 'presence_only';
  const disabled = await conversation.invoke(device, { operation: 'ask', question: 'What do you see?' });
  assert.match(disabled.answer, /needs on-demand vision/);
  assert.equal(capture.mock.callCount(), 2);
  assert.equal(chat.mock.callCount(), 1);

  device.settings.reachy.safeSettings.visionMode = 'on_demand';
  const cameraQuestions = [
    'Can you tell me what you see right now?',
    'What are you actually seeing?',
    'Please tell me what you’re looking at.',
    'Hey, Anna, what’s right in front of you?',
    'Can you really see me sitting in front of you?',
    'Look around the room and tell me what stands out.'
  ];
  for (const question of cameraQuestions) {
    assert.deepEqual(await conversation.invoke(device, { operation: 'ask', question }, { wakeWord: 'Hey Anna' }),
      result, question);
  }
  assert.equal(capture.mock.callCount(), 2 + cameraQuestions.length);
  assert.equal(textAnswer.mock.callCount(), textQuestions.length);
});

test('indoor voice questions use the selected monitor or requested room and keep readings local', async (t) => {
  const now = new Date();
  t.mock.method(settingsService, 'getSetting', async () => 'America/Denver');
  const outdoor = t.mock.method(weatherService, 'fetchHomeVoiceWeather', async () => null);
  t.mock.method(indoorClimate, 'getLatestSnapshot', async () => ({
    deviceName: 'Living Room Atmosphere', room: 'Living room', isOnline: true, observedAt: now,
    temperatureF: 77.1, humidityPct: 38, co2Ppm: 510, device: 'internal-id'
  }));
  t.mock.method(indoorClimate, 'listClimateSensors', async () => []);
  t.mock.method(Device, 'find', () => ({ select: () => ({ lean: async () => [{
    name: 'Theater thermostat', room: 'Theater', temperature: 66.2, targetTemperature: 70,
    isOnline: true, lastSeen: now
  }] }) }));
  const chat = t.mock.fn(async () => ({ message: { content: 'Here is the indoor reading.' } }));
  const settings = { address: 'http://127.0.0.1:8000', provider: 'omlx', model: 'fixture' };
  const connection = {
    provider: { chat },
    settings: { ...omlxSettings.settingsFor({ webSearchMode: 'always' }), model: 'fixture' },
    capabilities: {
      models: [{ id: 'fixture', chat: true }], capabilities: { search: { state: 'available' } }, mcp: { tools: [] }
    }
  };
  const options = { voice: true, connection };
  const question = 'What is the temperature inside the home?';
  await localModel.answerQuestion(question, settings, options);
  await localModel.answerQuestion('And the humidity?', settings, { ...options, history: [{ role: 'user', content: question }] });
  await localModel.answerQuestion('How cold is the theater?', settings, options);
  await localModel.answerQuestion('What is the temperature in the garage?', settings, options);
  await localModel.answerQuestion(question, settings, { connection, includeHomeContext: true });
  const [home, humidity, theater, missing, preview] = chat.mock.calls.map(call => call.arguments[0][0].content);
  assert.match(home, /Living Room Atmosphere.*"current":true,"temperatureF":77\.1/);
  assert.doesNotMatch(home, /internal-id/);
  assert.match(humidity, /"humidityPct":38/);
  assert.match(theater, /"temperatureF":66\.2.*"setpointF":70/);
  assert.match(missing, /"requestedRoom":"garage","readings":\[\]/);
  assert.match(preview, /Living Room Atmosphere.*"temperatureF":77\.1.*"humidityPct":38/);
  assert.equal(outdoor.mock.callCount(), 0);
  for (const call of chat.mock.calls) assert.deepEqual(call.arguments[3].tools, []);

  const tool = conversation.nativeTools({}).find(entry => entry.spec.function.name === 'homebrain_indoor_climate');
  const result = await tool.run({ room: 'Theater' });
  assert.equal(result.readings[0].temperatureF, 66.2);
});

test('the saved HomeBrain forecast grounds voice replies without a public web search', async (t) => {
  t.mock.method(settingsService, 'getSetting', async () => 'America/Denver');
  const fetchWeather = t.mock.method(weatherService, 'fetchHomeVoiceWeather', async () => ({
    location: 'Fixture City',
    timezone: 'America/Denver',
    current: { condition: 'Clear', temperatureF: 46 }
  }));
  const capabilities = {
    models: [{ id: 'fixture', chat: true }],
    capabilities: { search: { state: 'available' } },
    mcp: { tools: [] }
  };
  const settings = { address: 'http://127.0.0.1:8000', provider: 'omlx', model: 'fixture' };
  const calls = [];
  const connection = {
    capabilities,
    settings: { ...omlxSettings.settingsFor({ webSearchMode: 'always' }), model: 'fixture' },
    provider: {
      async chat(messages, _settings, _capabilities, options) {
        calls.push({ prompt: messages[0].content, tools: options.tools });
        return { message: { content: 'It is 46 degrees and clear.' } };
      }
    }
  };
  const question = 'What is the weather today?';
  const options = { voice: true, connection };
  assert.equal((await localModel.answerQuestion(question, settings, options)).research.performed, false);
  await localModel.answerQuestion('And tomorrow?', settings, { ...options, history: [{ role: 'user', content: question }] });
  assert.equal(fetchWeather.mock.callCount(), 2);
  assert.equal(calls.length, 2);
  for (const { prompt, tools } of calls) {
    assert.match(prompt, /Fixture City.*"temperatureF":46/);
    assert.match(prompt, /America\/Denver/);
    assert.deepEqual(tools, []);
  }
  capabilities.capabilities.search.state = 'unsupported';
  await localModel.answerQuestion('What is the weather today in Boston?', settings, options);
  assert.equal(fetchWeather.mock.callCount(), 2);
  assert.doesNotMatch(calls.at(-1).prompt, /Fixture City/);
});

test('local model destinations accept private addresses and reject external and metadata addresses', () => {
  assert.equal(localModel.normalizeAddress('192.168.2.81'), 'http://192.168.2.81:11434');
  assert.equal(localModel.normalizeAddress('fd00::1'), 'http://[fd00::1]:11434');
  assert.equal(localModel.normalizeAddress('127.0.0.1:1234'), 'http://127.0.0.1:1234');
  assert.equal(localModel.normalizeAddress('192.168.2.81:80'), 'http://192.168.2.81:80');
  assert.equal(localModel.normalizeAddress('http://models.local:8000/omlx'), 'http://models.local:8000/omlx');
  for (const address of ['8.8.8.8', '169.254.169.254', 'http://[::ffff:169.254.169.254]',
    'http://user@127.0.0.1', '192.168.0.1/api/../tags', 'https://127.0.0.1/path?key=secret']) {
    assert.throws(() => localModel.normalizeAddress(address), { status: 400 });
  }
});

test('selects a discovered model, keeps the PIN private, and sends the saved prompt', async (t) => {
  const calls = [];
  const modelServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ path: req.url, authorization: req.headers.authorization, body: Buffer.concat(chunks).toString() });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/tags') {
      res.writeHead(404).end('{}');
    } else if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'local-model' }, { id: 'local-model' }, null] }));
    } else {
      res.end(JSON.stringify({ choices: [{ message: { content: 'A short spoken answer.' } }] }));
    }
  });
  await new Promise(resolve => modelServer.listen(0, '127.0.0.1', resolve));
  t.after(() => modelServer.close());
  const address = `http://127.0.0.1:${modelServer.address().port}`;
  t.mock.method(credentials, 'store', async () => 'sealed-reference');
  t.mock.method(credentials, 'load', async () => ({ address, pin: 'synthetic-key' }));
  const settings = await localModel.prepareSettings({}, {
    enabled: true, address, model: 'local-model', systemPrompt: 'Speak warmly.', pin: 'synthetic-key'
  });
  assert.equal(settings.provider, 'openai');
  assert.equal(localModel.publicSettings(settings).pinSaved, true);
  assert.ok(!JSON.stringify(localModel.publicSettings(settings)).includes('sealed-reference'));
  assert.deepEqual(await localModel.answerQuestion('Hello', settings), {
    modelConfigured: true, answer: 'A short spoken answer.'
  });
  assert.deepEqual(calls.map(call => call.path), ['/api/tags', '/v1/models', '/openapi.json', '/v1/chat/completions']);
  const last = calls.at(-1);
  assert.equal(last.authorization, 'Bearer synthetic-key');
  assert.deepEqual(JSON.parse(last.body).messages, [
    { role: 'system', content: 'Speak warmly.' }, { role: 'user', content: 'Hello' }
  ]);
});

test('enables only explicitly selected enrolled devices and lists only eligible targets', async () => {
  await assert.rejects(conversation.invoke({ settings: {} }, { operation: 'list' }), { status: 403 });
  const devices = [
    { _id: 'light', type: 'light', name: 'Desk Light', room: 'Office', status: true },
    { _id: 'lock', type: 'lock', name: 'Door Lock', status: false }
  ];
  const targets = conversation.buildTargets({
    devices,
    scenes: [
      { _id: 'desk', name: 'Desk On', deviceActions: [{ deviceId: 'light', action: 'turn_on' }] },
      { _id: 'door', name: 'Door', deviceActions: [{ deviceId: 'lock', action: 'unlock' }] }
    ],
    workflows: [
      { _id: 'desk-flow', name: 'Office lights', enabled: true, actions: [{ type: 'scene_activate', target: 'desk' }] },
      { _id: 'outside', name: 'Webhook', enabled: true, actions: [{ type: 'http_request', target: 'local' }] }
    ]
  });
  assert.deepEqual(new Set(targets.map(target => target.id)), new Set(['light', 'office', 'desk', 'desk-flow']));
  assert.equal(conversation.matchingTargets(targets, { kind: 'device', onOnly: true })[0].name, 'Desk Light');
  assert.equal(conversation.matchingTargets(targets, { kind: 'device', name: 'desk', room: 'Office' })[0].id, 'light');
});

test('resolves natural room phrases to the right lights and clarifies ambiguous names', () => {
  const devices = [
    { _id: 'main', type: 'light', name: 'Living Room', room: 'Unassigned', status: true },
    { _id: 'fan', type: 'light', name: 'Living Room Fan', room: 'Unassigned', status: false },
    { _id: 'desk', type: 'light', name: 'Desk Light', room: 'Office', status: true },
    { _id: 'shelf', type: 'light', name: 'Shelf Lamp', room: 'Office', status: false },
    { _id: 'another-desk', type: 'light', name: 'Desk Light', room: 'Workshop', status: true },
    { _id: 'office-switch', type: 'switch', name: 'Sound System', room: 'Office', status: true }
  ];
  const targets = conversation.buildTargets({ devices, scenes: [], workflows: [] });
  const matches = (name, extra = {}) =>
    conversation.matchingTargets(targets, { kind: 'device', operation: 'turn_off', name, ...extra });

  assert.deepEqual(matches('the living room lights').map(target => target.id), ['main']);
  assert.deepEqual(matches('lights in the living room', { room: 'Living Room' }).map(target => target.id), ['main']);
  assert.deepEqual(matches('Living Room', { room: 'Living Room' }).map(target => target.id), ['main']);
  assert.deepEqual(matches('office desk lamp', { room: 'Office' }).map(target => target.id), ['desk']);
  assert.deepEqual(matches('desk lamp').map(target => target.id).sort(), ['another-desk', 'desk']);
  assert.deepEqual(matches('the office lights').map(target => [target.kind, target.members]), [['room', ['desk', 'shelf']]]);
  assert.deepEqual(matches('lights', { room: 'Office', operation: 'list', onOnly: true }).map(target => target.id), ['desk']);
  assert.deepEqual(matches('the living room chandelier'), []);
});

test('a room command dispatches to its eligible lights and records a partial failure', async t => {
  const inventory = [
    { _id: 'desk', type: 'light', name: 'Desk Lamp', room: 'Office' },
    { _id: 'shelf', type: 'light', name: 'Shelf Lamp', room: 'Office' },
    { _id: 'other', type: 'light', name: 'Other Lamp', room: 'Bedroom' },
    { _id: 'siren', type: 'switch', name: 'Siren', room: 'Office', properties: { supportsSirenSound: true } }
  ];
  const lean = items => ({ lean: async () => items });
  t.mock.method(devices, 'getAllDevices', async () => inventory);
  t.mock.method(Device, 'find', () => ({ select: () => lean(inventory) }));
  for (const Model of [DeviceGroup, Scene, Workflow]) t.mock.method(Model, 'find', () => lean([]));
  t.mock.method(Receipt.collection, 'createIndex', async () => {});
  t.mock.method(Receipt, 'findById', () => lean(null));
  t.mock.method(Receipt, 'create', async () => {});
  t.mock.method(events, 'publishSafe', async () => {});
  let complete;
  const finished = new Promise(resolve => { complete = resolve; });
  t.mock.method(Receipt, 'updateOne', async (_filter, update) => complete(update.$set));
  const control = t.mock.method(devices, 'controlDevice', async id => {
    if (id === 'shelf') throw new Error('Unreachable in test');
  });

  const accepted = await conversation.invoke({ _id: 'robot', settings: { reachy: { conversation: { enabled: true } } } },
    { operation: 'turn_off', kind: 'device', name: 'lights in the office', requestId: randomUUID() });
  assert.equal(accepted.state, 'running');
  const receipt = await finished;
  assert.equal(receipt.state, 'failed');
  assert.match(receipt.message, /Only 1 of 2 lights responded/);
  assert.deepEqual(control.mock.calls.map(call => call.arguments.slice(0, 2)).sort(),
    [['desk', 'turn_off'], ['shelf', 'turn_off']]);
});

test('natural commands control all matching Kitchen lights and follow-ups stay with the same speaker', async t => {
  const inventory = [
    { _id: 'bells', type: 'light', name: 'Kitchen Bells', room: 'Unassigned', status: false },
    { _id: 'sink', type: 'light', name: 'Kitchen Sink Light', room: 'Unassigned', status: true },
    { _id: 'theater', type: 'light', name: 'Theater Kitchenette Lights', room: 'Theater' },
    { _id: 'switch', type: 'switch', name: 'Kitchen Appliance Switch' },
    { _id: 'lock', type: 'lock', name: 'Kitchen Lock' },
    { _id: 'alarm', type: 'light', name: 'Kitchen Alarm', properties: { supportsAlarm: true } }
  ];
  const robot = {
    _id: 'light-language-robot', supportedWakeWords: ['Hey Anna'],
    settings: { reachy: { conversation: { enabled: true }, safeSettings: { identityEnabled: true } } }
  };
  const people = ['Matt', 'Riley'].map(name => ({ _id: name, name, enrollmentId: 'test', memoryEnabled: false }));
  const lean = items => ({ lean: async () => items });
  const receipts = new Map();
  t.mock.method(devices, 'getAllDevices', async () => inventory);
  t.mock.method(Device, 'find', () => ({ select: () => lean(inventory) }));
  for (const Model of [DeviceGroup, Scene, Workflow]) t.mock.method(Model, 'find', () => lean([]));
  t.mock.method(Receipt.collection, 'createIndex', async () => {});
  t.mock.method(Receipt, 'findById', id => lean(receipts.get(id)));
  t.mock.method(Receipt, 'create', async record => receipts.set(record._id, record));
  t.mock.method(Receipt, 'updateOne', async ({ _id }, { $set }) => Object.assign(receipts.get(_id), $set));
  t.mock.method(events, 'publishSafe', async () => {});
  t.mock.method(household, 'recognize', async (_robot, evidence) => people[evidence?.index]);
  t.mock.method(household, 'recall', async () => []);
  t.mock.method(household, 'memoryIsCurrent', async () => true);
  t.mock.method(household, 'remember', async () => {});
  const model = t.mock.method(localModel, 'answerQuestion', async () => ({ modelConfigured: true, answer: 'Clarify the scope.' }));
  const control = t.mock.method(devices, 'controlDevice', async () => {});
  const ask = (question, index = 0) => conversation.invoke(robot, { operation: 'ask', question }, {
    wakeWord: 'Hey Anna', authorizeIdentity: () => true, evidence: { index }
  });

  const result = await ask('Could you switch on all the lights in the kitchen?');
  assert.match(result.answer, /Matt, Turned on kitchen lights/);
  assert.deepEqual(control.mock.calls.map(call => call.arguments.slice(0, 2)), [['bells', 'turn_on'], ['sink', 'turn_on']]);
  assert.equal(model.mock.callCount(), 0);
  const listed = await conversation.invoke(robot, {
    operation: 'list', kind: 'device', name: 'kitchen lights', onOnly: true
  });
  assert.deepEqual(listed.targets.map(target => target.name), ['Kitchen Sink Light']);

  assert.match((await ask('And now turn them back off, please.', 1)).answer, /Which light or room/);
  assert.equal(control.mock.callCount(), 2);
  assert.match((await ask('And now turn them back off, please.')).answer, /Turned off kitchen lights/);
  assert.deepEqual(control.mock.calls.slice(2).map(call => call.arguments.slice(0, 2)),
    [['bells', 'turn_off'], ['sink', 'turn_off']]);

  await ask('Turn on the kitchen lights except Kitchen Bells.');
  assert.equal(model.mock.calls.at(-1).arguments[2].registeredTools.some(tool =>
    tool.spec.function.name === 'homebrain_control'), false);
  inventory.push({ _id: 'new', type: 'light', name: 'Kitchen New Light' });
  assert.match((await ask('Turn them back on.')).answer, /Those lights have changed/);
  assert.equal(control.mock.callCount(), 4);
});

test('a greeting preference never overrides an explicit wake, including during personality turns', async t => {
  const device = {
    _id: 'arrival-test', supportedWakeWords: ['Hey Anna', 'Hey Henry'],
    settings: { reachy: { safeSettings: { identityEnabled: true, personality: { enabled: true } },
      conversation: { enabled: true, wakeWordPrompts: { 'hey henry': 'Henry tone.' } } } }
  };
  t.mock.method(household, 'recognize', async () => ({ _id: 'matt', personality: 'hey anna', name: 'Matt' }));
  t.mock.method(household, 'memoryIsCurrent', async () => true);
  const answer = t.mock.method(localModel, 'answerQuestion', async () => ({ modelConfigured: true, answer: 'Hello' }));
  const ask = question => conversation.invoke(device, { operation: 'ask', question },
    { wakeWord: 'Hey Henry', authorizeIdentity: () => true });
  assert.equal((await ask("Who's the best robot?")).expression, 'happy');
  await ask('Tell me more');
  assert.equal(answer.mock.callCount(), 1);
  assert.equal(answer.mock.calls[0].arguments[1].systemPrompt, 'Henry tone.');
  assert.match(answer.mock.calls[0].arguments[2].bodyPrompt, /Current mood: happy/);
});

test('personality bounds, disabled state and mood decay', () => {
  const { begin } = require('../services/reachyPersonality');
  const config = { enabled: true, moodMinutes: 1 };
  for (const bad of [{ enabled: 1 }, { extra: 0 }, { energy: 101 }, { idleSeconds: 0 }]) {
    assert.throws(() => reachyMiniService.normalizeSafeSettings({ personality: bad }));
  }
  assert.equal(begin({}, 'a', 'act natural'), null);
  assert.equal(begin({ ...config, eggs: false }, 'a', 'act natural').answer, undefined);
  begin(config, 'a', 'great job', 1000).finish('Thank you');
  assert.match(begin(config, 'a', 'hello', 31000).prompt, /happy at 50%/);
  assert.match(begin(config, 'b', 'hello', 31000).prompt, /neutral/);
  assert.match(begin(config, 'a', 'hello', 62000).prompt, /neutral/);
});

test('a named landmark maps to a bounded pose and rejects ambiguous or invalid maps', () => {
  const body = require('../services/reachyEmbodiment');
  const locations = [{ name: 'Kitchen', angle: -28 }];
  assert.deepEqual(body.requestedMotion('Look at the kitchen!', 'hey anna', locations),
    { command: 'set_body_yaw', preset: { angleDeg: -28 } });
  assert.equal(body.requestedMotion('Look at the kitchen and turn it off', 'hey anna', locations), undefined);
  for (const bad of [[{ name: 'kitchen', angle: 46 }], [...locations, { name: 'the kitchen', angle: 5 }]]) {
    assert.throws(() => reachyMiniService.normalizeSafeSettings({ personality: { locations: bad } }));
  }
});

test('reports drop stale readings and workflow reports require opt-in', async t => {
  const home = require('../services/reachyHomeData');
  const sense = { currentPowerW: 720, lastSnapshotAt: new Date().toISOString() };
  t.mock.method(Device, 'find', filter => ({
    select() { return this; }, limit() { return this; },
    async lean() { return filter.type ? [{ type: 'light', status: true, isOnline: true }] : [{ properties: { sense } }]; }
  }));
  t.mock.method(weatherService, 'fetchHomeVoiceWeather', async () => ({ current: { temperatureF: 52 } }));
  t.mock.method(home, 'getIndoorClimate', async () => ({ readings: [{ current: false, temperatureF: 81 }] }));
  assert.equal(home.reportKind('Give me my morning briefing.'), 'morning');
  assert.equal(home.reportKind('how much power are we using right now?'), 'energy');
  assert.equal(home.reportKind('turn off the power'), null);
  assert.match(await home.report('morning'), /52.*720/);
  sense.dataStale = true;
  assert.doesNotMatch(await home.report('evening'), /81|720/);
  assert.match(await home.report('diagnostics'), /0 are marked offline/);
  const device = { _id: 'fixture', settings: { reachy: { safeSettings: {} } } };
  t.mock.method(reachyMiniService, 'resolveRobot', async () => device);
  const speak = t.mock.method(reachyMiniService, 'speak', async () => ({}));
  const action = { target: 'fixture', parameters: { action: 'home_report', report: 'morning' } };
  await assert.rejects(reachyMiniService.executeWorkflowAction(action), /disabled/);
  device.settings.reachy.safeSettings.personality = { enabled: true, homeReports: true };
  await reachyMiniService.executeWorkflowAction(action);
  assert.match(speak.mock.calls[0].arguments[1], /Good morning/);
});
