const Ajv = require('ajv');
const { createHash } = require('node:crypto');
const credentials = require('./workflowCredentialService');
const { normalizeAddress, request, problem, text } = require('./localModelHttp');
const { OmlxProvider, identify } = require('./omlxProvider');
const { researchAnswer } = require('./omlxResearch');
const native = require('./omlxSettings');
const settingsService = require('./settingsService');
const weatherService = require('./weatherService');
const homeData = require('./reachyHomeData');

const protocols = {
  ollama: { models: '/api/tags', chat: '/api/chat' },
  openai: { models: '/v1/models', chat: '/v1/chat/completions' }
};
const knownServers = new Map();
const forecastPeriod = '(?:today|tomorrow|tonight|right now|this (?:morning|afternoon|evening|weekend))';
const homeForecastSuffix = '(?: (?:like|here|outside|at home|(?:for )?' + forecastPeriod + '))*';
const homeForecastQuestion = new RegExp(
  "^(?:(?:(?:what|how)(?:'s| is)|tell me|give me|show me) )?(?:the )?(?:today's |tomorrow's )?" +
  '(?:weather(?: forecast)?|forecast|(?:outdoor )?temperature)' + homeForecastSuffix + '$'
);
const homePrecipitationQuestion = new RegExp(
  '^(?:will it|is it going to|is it) (?:rain(?:ing)?|snow(?:ing)?)' + homeForecastSuffix + '$'
);
const forecastFollowUp = new RegExp('^(?:and |what about |how about )?' + forecastPeriod + '$');

function isHomeForecast(question) {
  const normalized = voiceWords(question);
  return homeForecastQuestion.test(normalized) || homePrecipitationQuestion.test(normalized);
}

function voiceWords(question) {
  return text(question).toLowerCase().replace(/’/g, "'").replace(/[?.!]+$/, '').replace(/\s+/g, ' ')
    .replace(/^please | please$/g, '');
}

async function homeVoiceContext(question, settings, options) {
  const previousQuestion = options.history?.findLast(message => message.role === 'user')?.content;
  const indoorClimate = await homeData.indoorContext(question, previousQuestion);
  const homeWeather = !indoorClimate && (isHomeForecast(question)
    || (forecastFollowUp.test(voiceWords(question)) && isHomeForecast(previousQuestion)));
  const [savedTimeZone, forecast] = await Promise.all([
    settingsService.getSetting('timezone').catch(() => undefined),
    homeWeather ? weatherService.fetchHomeVoiceWeather().catch(() => null) : undefined
  ]);
  const defaultTimeZone = native.settingsFor(settings.omlx).timezone;
  let timeZone = forecast?.timezone || savedTimeZone || defaultTimeZone;
  let clock;
  try {
    clock = new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'full', timeStyle: 'short' });
  } catch {
    timeZone = defaultTimeZone;
    clock = new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'full', timeStyle: 'short' });
  }
  return {
    homeWeather,
    indoorClimate: Boolean(indoorClimate),
    instructions: [
      'Use the robot’s saved HomeBrain home as the default for “here” and “at home.” ' +
        'Use a place explicitly named by the user for that question.',
      'The current time at the HomeBrain home is ' + clock.format(new Date()) + ' (' + timeZone + ').',
      indoorClimate && (homeData.indoorInstructions + ' ' + JSON.stringify(indoorClimate)),
      homeWeather && (forecast
        ? 'This is the current HomeBrain forecast for the saved home. Use these figures for the requested time ' +
          'and use the timestamps to distinguish today from tomorrow. Say when a requested fact is missing. ' +
          JSON.stringify(forecast)
        : 'The saved HomeBrain forecast is unavailable. Say that and avoid guessing the weather.')
    ].filter(Boolean).join('\n\n')
  };
}

function normalizePin(value) {
  if (typeof value !== 'string' || value.length > 256 || !/^[!-~]*$/.test(value.trim())) {
    throw problem(400, 'Enter a PIN or API key without spaces.');
  }
  return value.trim();
}

async function pinFor(input, settings, address) {
  if (Object.hasOwn(input, 'pin')) return normalizePin(input.pin);
  if (!settings.pinRef || settings.address !== address) return '';
  const saved = await credentials.load(settings.pinRef);
  return saved.address === address ? normalizePin(saved.pin) : '';
}

async function probeNative(address, signal, refresh = false, pin = '') {
  const cacheKey = createHash('sha256').update(address + '\0' + pin).digest('hex');
  const previous = knownServers.get(cacheKey);
  if (!refresh && previous?.expires > Date.now()) return previous.schema;
  const schema = await identify(address, signal, pin);
  if (knownServers.size >= 64) knownServers.delete(knownServers.keys().next().value);
  knownServers.set(cacheKey, { schema, expires: Date.now() + (schema ? 300000 : 30000) });
  return schema;
}

async function discoverModels(input, settings = {}, options = {}) {
  const address = normalizeAddress(input.address);
  const pin = await pinFor(input, settings, address);
  for (const [provider, protocol] of Object.entries(protocols)) {
    let response;
    try {
      response = await request(address, protocol.models, pin, { signal: options.signal });
    } catch (error) {
      if (error.response?.status === 401 || error.response?.status === 403) {
        throw problem(401, 'The model server rejected the PIN or API key.');
      }
      if (options.signal?.aborted) throw error;
      if (error.status === 400) throw error;
      if (!error.response) throw problem(502, 'HomeBrain could not reach the model server at that address.');
      continue;
    }
    const entries = provider === 'ollama' ? response.data?.models : response.data?.data;
    if (!Array.isArray(entries)) continue;
    const models = [...new Set(entries.map(entry => text(provider === 'ollama' ? entry?.name || entry?.model : entry?.id))
      .filter(id => id && id.length <= 240 && !/[\u0000-\u001f\u007f]/.test(id)))].slice(0, 150);
    if (provider === 'openai') {
      const schema = await probeNative(address, options.signal, true, pin);
      if (schema || entries.some(entry => entry?.owned_by === 'omlx')) {
        const capabilities = await new OmlxProvider(address, pin).capabilities({
          force: true, signal: options.signal, schema, modelEntries: entries
        });
        return { address, provider: 'omlx', models: capabilities.models.filter(model => model.chat).map(model => model.id), capabilities };
      }
    }
    return { address, provider, models };
  }
  throw problem(502, 'The address did not return a model list from oMLX, Ollama, or an OpenAI-compatible server.');
}

function publicSettings(settings = {}) {
  return {
    enabled: settings.enabled === true,
    address: settings.address || '',
    provider: settings.provider || '',
    model: settings.model || '',
    systemPrompt: settings.systemPrompt || '',
    wakeWordPrompts: settings.wakeWordPrompts || {},
    pinSaved: Boolean(settings.pinRef),
    realtimeVoiceProfileId: settings.realtimeVoiceProfileId || '',
    omlx: native.settingsFor(settings.omlx)
  };
}

function personalityPrompt(value) {
  if (typeof value !== 'string' || value.length > 4000) {
    throw problem(400, 'Use a personality prompt of up to 4,000 characters.');
  }
  return value.trim();
}

function updateWakeWordPrompts(current, updates, supportedWakeWords) {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    throw problem(400, 'Provide a personality prompt for each selected wake phrase.');
  }
  const supported = new Set((supportedWakeWords || []).map(phrase => text(phrase).toLowerCase())
    .filter(phrase => phrase.startsWith('hey ')));
  const prompts = Object.fromEntries(Object.entries(current || {}).filter(([phrase]) => supported.has(phrase)));
  const seen = new Set();
  for (const [phrase, value] of Object.entries(updates)) {
    const key = text(phrase).toLowerCase();
    if (!supported.has(key) || seen.has(key)) {
      throw problem(400, 'Choose each configured Reachy wake phrase once.');
    }
    seen.add(key);
    const prompt = personalityPrompt(value);
    if (prompt) prompts[key] = prompt;
    else delete prompts[key];
  }
  return prompts;
}

async function prepareSettings(current, input, supportedWakeWords = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['enabled', 'address', 'pin', 'model', 'systemPrompt', 'wakeWordPrompts', 'realtimeVoiceProfileId', 'omlx'].includes(key))) {
    throw problem(400, 'Invalid Reachy Conversation settings.');
  }
  const next = { ...current };
  if (Object.hasOwn(input, 'enabled')) {
    if (typeof input.enabled !== 'boolean') throw problem(400, 'Enabled must be a boolean.');
    next.enabled = input.enabled;
  }
  if (Object.hasOwn(input, 'systemPrompt')) next.systemPrompt = personalityPrompt(input.systemPrompt);
  if (Object.hasOwn(input, 'wakeWordPrompts')) {
    next.wakeWordPrompts = updateWakeWordPrompts(current.wakeWordPrompts, input.wakeWordPrompts, supportedWakeWords);
  }
  if (Object.hasOwn(input, 'omlx')) next.omlx = native.settingsFor(current.omlx, input.omlx);
  if (Object.hasOwn(input, 'realtimeVoiceProfileId')) {
    const profileId = input.realtimeVoiceProfileId;
    if (typeof profileId !== 'string' || (profileId && !/^[a-f0-9]{24}$/i.test(profileId))) {
      throw problem(400, 'Select an existing HomeBrain voice profile.');
    }
    next.realtimeVoiceProfileId = profileId;
  }
  if (!['address', 'model', 'pin'].some(key => Object.hasOwn(input, key))) return next;

  const rawAddress = Object.hasOwn(input, 'address') ? text(input.address) : current.address;
  if (!rawAddress) {
    if (text(input.model) || text(input.pin)) throw problem(400, 'Enter the model server address first.');
    return { ...next, address: '', provider: '', model: '', pinRef: null };
  }
  const address = normalizeAddress(rawAddress);
  const model = Object.hasOwn(input, 'model') ? text(input.model) : current.model;
  if (!model || model.length > 240) throw problem(400, 'Select a model from the list.');
  if (address === current.address && model === current.model && !Object.hasOwn(input, 'pin') && current.provider !== 'openai') return next;

  const discovered = await discoverModels({ ...input, address }, current);
  if (!discovered.models.includes(model)) throw problem(400, 'The selected chat model is not available at that address.');
  const pin = await pinFor(input, current, address);
  const pinRef = Object.hasOwn(input, 'pin') || address !== current.address
    ? (pin ? await credentials.store({ address, pin }) : null)
    : current.pinRef;
  return { ...next, address, model, provider: discovered.provider, pinRef };
}

async function nativeConnection(settings, { force = false, signal, address, pin } = {}) {
  const host = normalizeAddress(address || settings.address);
  const key = await pinFor(pin === undefined ? {} : { pin }, settings, host);
  const schema = await probeNative(host, signal, force, key);
  if (!schema && settings.provider !== 'omlx') return null;
  const provider = new OmlxProvider(host, key);
  const capabilities = await provider.capabilities({ force, schema, signal });
  return { provider, capabilities, settings: { ...native.settingsFor(settings.omlx), model: settings.model, systemPrompt: settings.systemPrompt } };
}

async function structuredAnswer(connection, question, schema, options) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema) || JSON.stringify(schema).length > 10000) {
    throw problem(400, 'Provide a JSON Schema of up to 10,000 characters.');
  }
  if (!connection.capabilities.chatFields.includes('response_format')) {
    throw problem(409, 'This oMLX server does not advertise native structured output.');
  }
  let validate;
  try {
    validate = new Ajv({ strict: false, validateFormats: false, ownProperties: true }).compile(schema);
  } catch {
    throw problem(400, 'The response JSON Schema is invalid or cannot be resolved locally.');
  }
  const messages = [
    { role: 'system', content: connection.settings.systemPrompt || 'Return valid JSON matching the supplied schema.' },
    { role: 'user', content: question }
  ];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await connection.provider.chat(messages, connection.settings, connection.capabilities, {
      stream: false, signal: options.signal, maxTokens: 1500,
      responseFormat: { type: 'json_schema', json_schema: { name: 'homebrain_answer', strict: true, schema } }
    });
    let value;
    try {
      value = JSON.parse(result.message.content);
    } catch {
      value = undefined;
    }
    if (value !== undefined && validate(value)) {
      return { modelConfigured: true, answer: JSON.stringify(value, null, 2), structured: value, sources: [], activity: [] };
    }
    messages.push(
      { role: 'assistant', content: text(result.message.content).slice(0, 3000) },
      { role: 'user', content: 'Correct your previous response to match every requirement of the JSON Schema. Return only the JSON value.' }
    );
  }
  throw problem(502, 'oMLX did not return a valid response matching the JSON Schema.');
}

async function answerQuestion(question, settings, options = {}) {
  const prompt = text(question);
  const limit = options.voice ? 1500 : 8000;
  if (!prompt || prompt.length > limit) throw problem(400, 'Enter a question of up to ' + limit + ' characters.');
  if (!settings.address || !settings.model || !['omlx', ...Object.keys(protocols)].includes(settings.provider)) {
    return { modelConfigured: false };
  }
  const address = normalizeAddress(settings.address);
  try {
    const useHomeContext = (options.voice || options.includeHomeContext) && !options.motionTool;
    const homeContext = useHomeContext ? await homeVoiceContext(prompt, settings, options) : undefined;
    if (settings.provider !== 'ollama') {
      const connection = options.connection || await nativeConnection(settings, { signal: options.signal });
      if (connection) {
        const model = connection.capabilities.models.find(candidate => candidate.id === settings.model);
        if (!model?.chat) throw problem(409, 'The selected oMLX chat model is unavailable. Refresh the model list.');
        const promptSettings = {
          ...connection.settings,
          systemPrompt: [settings.systemPrompt ?? connection.settings.systemPrompt, options.bodyPrompt].filter(Boolean).join('\n\n')
        };
        if (options.motionTool) {
          if (!promptSettings.toolCalling || model.toolCalling === false) {
            return { modelConfigured: true, answer: 'Motion tools are unavailable for the selected model.' };
          }
          return await researchAnswer(connection.provider, connection.capabilities, {
            ...promptSettings, webSearchMode: 'disabled', approvedMcp: []
          }, {
            ...options, question: prompt, registeredTools: [options.motionTool],
            requiredTool: options.motionTool.spec.function.name
          });
        }
        if (options.schema) return await structuredAnswer({ ...connection, settings: promptSettings }, prompt, options.schema, options);
        return await researchAnswer(connection.provider, connection.capabilities, promptSettings, {
          ...options, homeContext, question: prompt
        });
      }
    }
    if (options.motionTool) return { modelConfigured: true, answer: 'Motion tools require a tool-capable oMLX model.' };
    if (options.schema || options.content) throw problem(409, 'Choose a compatible oMLX model to use this input.');
    const pin = await pinFor({}, settings, address);
    const messages = [
      { role: 'system', content: [
        settings.systemPrompt || 'You are a Reachy Mini assistant. Give a concise, helpful spoken answer.',
        options.bodyPrompt,
        homeContext?.instructions
      ].filter(Boolean).join('\n\n') },
      ...(options.history || []), { role: 'user', content: prompt }
    ];
    const { data } = await request(address, protocols[settings.provider].chat, pin, {
      signal: options.signal, timeout: 14000,
      data: {
        model: settings.model, messages, stream: false,
        ...(settings.provider === 'ollama' ? { options: { num_predict: 192 } } : { max_tokens: 192 })
      }
    });
    const answer = text(settings.provider === 'ollama' ? data.message?.content : data.choices?.[0]?.message?.content);
    if (!answer) throw problem(502, 'The selected local model did not return an answer.');
    options.onEvent?.('delta', { text: answer });
    return { modelConfigured: true, answer: answer.slice(0, 2400) };
  } catch (error) {
    if (options.signal?.aborted || error.status) throw error;
    if (error.response?.status === 401 || error.response?.status === 403) {
      throw problem(401, 'The selected model server rejected its API key.');
    }
    throw problem(502, 'The selected local model did not return an answer.');
  }
}

module.exports = { normalizeAddress, discoverModels, publicSettings, prepareSettings, answerQuestion, nativeConnection, structuredAnswer };
