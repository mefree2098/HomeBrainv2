const axios = require('axios');
const { BlockList, isIP } = require('node:net');
const credentials = require('./workflowCredentialService');

const lan = new BlockList();
for (const [subnet, prefix] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8]]) {
  lan.addSubnet(subnet, prefix, 'ipv4');
}
lan.addSubnet('fc00::', 7, 'ipv6');
lan.addAddress('::1', 'ipv6');

const problem = (status, message) => Object.assign(new Error(message), { status });
const text = value => typeof value === 'string' ? value.trim() : '';
const protocols = {
  ollama: { models: '/api/tags', chat: '/api/chat' },
  openai: { models: '/v1/models', chat: '/v1/chat/completions' }
};

function normalizeAddress(value) {
  const raw = text(value);
  let url;
  try {
    if (!raw || raw.length > 160 || /[\s\\?#]/.test(raw)) throw new Error();
    url = new URL(raw.includes('://') ? raw : `http://${isIP(raw) === 6 ? `[${raw}]` : raw}`);
  } catch {
    throw problem(400, 'Enter a local IP address with an optional port.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  if (!['http:', 'https:'].includes(url.protocol) || !family || !lan.check(host, `ipv${family}`)
    || url.username || url.password || url.pathname !== '/') {
    throw problem(400, 'Use a private LAN or loopback IP address for the model server.');
  }
  // Preserve an explicitly supplied port even when URL treats it as the default.
  const explicitPort = isIP(raw) === 6 ? '' : raw.match(/:(\d+)\/?$/)?.[1];
  const port = url.port || explicitPort || (url.protocol === 'http:' ? '11434' : '');
  if (port && Number(port) < 1) throw problem(400, 'Enter a valid model server port.');
  return `${url.protocol}//${url.hostname}${port ? `:${Number(port)}` : ''}`;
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

async function request(address, path, pin, data, timeout = 3500) {
  return axios.request({
    baseURL: normalizeAddress(address),
    url: path,
    allowAbsoluteUrls: false,
    method: data ? 'POST' : 'GET',
    data,
    headers: pin ? { Authorization: `Bearer ${pin}` } : {},
    timeout,
    proxy: false,
    maxRedirects: 0,
    maxContentLength: 512 * 1024
  });
}

async function discoverModels(input, settings = {}) {
  const address = normalizeAddress(input.address);
  const pin = await pinFor(input, settings, address);
  for (const [provider, protocol] of Object.entries(protocols)) {
    let response;
    try {
      response = await request(address, protocol.models, pin);
    } catch (error) {
      if (error.response?.status === 401 || error.response?.status === 403) {
        throw problem(401, 'The model server rejected the PIN or API key.');
      }
      if (!error.response) throw problem(502, 'HomeBrain could not reach the model server at that address.');
      continue;
    }
    const entries = provider === 'ollama' ? response.data?.models : response.data?.data;
    if (!Array.isArray(entries)) continue;
    const models = [...new Set(entries.map(entry => text(provider === 'ollama' ? entry?.name || entry?.model : entry?.id))
      .filter(id => id && id.length <= 240 && !/[\u0000-\u001f\u007f]/.test(id)))].slice(0, 150);
    return { address, provider, models };
  }
  throw problem(502, 'The address did not return an Ollama or OpenAI-compatible model list.');
}

function publicSettings(settings = {}) {
  return {
    enabled: settings.enabled === true,
    address: settings.address || '',
    provider: settings.provider || '',
    model: settings.model || '',
    systemPrompt: settings.systemPrompt || '',
    pinSaved: Boolean(settings.pinRef),
    realtimeVoiceProfileId: settings.realtimeVoiceProfileId || ''
  };
}

async function prepareSettings(current, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['enabled', 'address', 'pin', 'model', 'systemPrompt', 'realtimeVoiceProfileId'].includes(key))) {
    throw problem(400, 'Invalid Reachy Conversation settings.');
  }
  const next = { ...current };
  if (Object.hasOwn(input, 'enabled')) {
    if (typeof input.enabled !== 'boolean') throw problem(400, 'Enabled must be a boolean.');
    next.enabled = input.enabled;
  }
  if (Object.hasOwn(input, 'systemPrompt')) {
    if (typeof input.systemPrompt !== 'string' || input.systemPrompt.length > 4000) {
      throw problem(400, 'Use a personality prompt of up to 4,000 characters.');
    }
    next.systemPrompt = input.systemPrompt.trim();
  }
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
  if (address === current.address && model === current.model && !Object.hasOwn(input, 'pin')) return next;

  const discovered = await discoverModels({ ...input, address }, current);
  if (!discovered.models.includes(model)) throw problem(400, 'The selected model is not available at that address.');
  const pin = await pinFor(input, current, address);
  const pinRef = Object.hasOwn(input, 'pin') || address !== current.address
    ? (pin ? await credentials.store({ address, pin }) : null)
    : current.pinRef;
  return { ...next, address, model, provider: discovered.provider, pinRef };
}

async function answerQuestion(question, settings) {
  const prompt = text(question);
  if (!prompt || prompt.length > 1500) throw problem(400, 'Ask a question of up to 1,500 characters.');
  if (!settings.address || !settings.model || !Object.hasOwn(protocols, settings.provider)) {
    return { modelConfigured: false };
  }
  const address = normalizeAddress(settings.address);
  const pin = await pinFor({}, settings, address);
  const messages = [
    { role: 'system', content: settings.systemPrompt || 'You are a Reachy Mini assistant. Give a concise, helpful spoken answer.' },
    { role: 'user', content: prompt }
  ];
  try {
    const { data } = await request(address, protocols[settings.provider].chat, pin, {
      model: settings.model, messages, stream: false,
      ...(settings.provider === 'ollama' ? { options: { num_predict: 192 } } : { max_tokens: 192 })
    }, 14000);
    const answer = text(settings.provider === 'ollama' ? data.message?.content : data.choices?.[0]?.message?.content);
    if (!answer) throw new Error('Empty model response');
    return { modelConfigured: true, answer: answer.slice(0, 2400) };
  } catch {
    throw problem(502, 'The selected local model did not return an answer.');
  }
}

module.exports = { normalizeAddress, discoverModels, publicSettings, prepareSettings, answerQuestion };
