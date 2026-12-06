const { createHash } = require('node:crypto');
const { request, problem, text } = require('./localModelHttp');

const endpoints = {
  health: '/health',
  models: '/v1/models',
  modelDetails: '/v1/models/status',
  status: '/api/status',
  chat: '/v1/chat/completions',
  completions: '/v1/completions',
  responses: '/v1/responses',
  messages: '/v1/messages',
  countTokens: '/v1/messages/count_tokens',
  tokenize: '/tokenize',
  detokenize: '/detokenize',
  search: '/v1/web/search',
  fetchPage: '/v1/web/fetch',
  embeddings: '/v1/embeddings',
  rerank: '/v1/rerank',
  transcription: '/v1/audio/transcriptions',
  audioProcess: '/v1/audio/process',
  speech: '/v1/audio/speech',
  voices: '/v1/audio/voices',
  mcpServers: '/v1/mcp/servers',
  mcpTools: '/v1/mcp/tools',
  mcpExecute: '/v1/mcp/execute'
};
const DEFAULT_CAPABILITY_TTL = 5 * 60 * 1000;
const snapshots = new Map();
const operations = new Map();
const paramsFor = {
  temperature: 'temperature', topP: 'top_p', topK: 'top_k', minP: 'min_p', maxTokens: 'max_tokens',
  repetitionPenalty: 'repetition_penalty', frequencyPenalty: 'frequency_penalty', presencePenalty: 'presence_penalty',
  stop: 'stop', seed: 'seed', reasoningEffort: 'reasoning_effort', thinkingBudget: 'thinking_budget'
};

function schemaEndpoint(schema, path) {
  const operation = schema?.paths?.[path];
  const reference = operation?.post?.requestBody?.content?.['application/json']?.schema?.$ref;
  return reference ? schema.components?.schemas?.[reference.split('/').at(-1)]?.properties || {} : {};
}

async function identify(address, signal, pin = '') {
  try {
    const { data } = await request(address, '/openapi.json', pin, { timeout: 2200, signal });
    return /^omlx(?:\s|$)/i.test(text(data?.info?.title)) ? data : null;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

function readModel(entry, details) {
  const advertised = details.find(item => item.id === entry.id || item.model_alias === entry.id);
  const type = text(advertised?.model_type || entry.model_type) || (entry.id === 'MarkItDown' ? 'markitdown' : 'unknown');
  const modalities = Array.isArray(advertised?.modalities || entry.modalities)
    ? (advertised?.modalities || entry.modalities).filter(value => ['text', 'image', 'video', 'audio'].includes(value))
    : [];
  return {
    id: entry.id,
    type,
    chat: ['llm', 'vlm', 'unknown'].includes(type),
    vision: modalities.includes('image') || type === 'vlm',
    video: modalities.includes('video'),
    audio: modalities.includes('audio') || advertised?.supports_audio === true,
    realtimeTranscription: advertised?.realtime_stt === true,
    loaded: advertised?.loaded === true,
    thinking: typeof advertised?.thinking_default === 'boolean' ? advertised.thinking_default : null,
    contextWindow: positive(advertised?.max_context_window || entry.max_model_len),
    maxTokens: positive(advertised?.max_tokens),
    source: text(advertised?.source_model_id) || null
  };
}

function positive(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function nativeTool(source) {
  const name = text(source?.name);
  const server = text(source?.server);
  if (!/^[a-z0-9_.:-]{1,140}$/i.test(name) || !server || server.length > 140) return null;
  const parameters = source.parameters && typeof source.parameters === 'object' && !Array.isArray(source.parameters)
    ? source.parameters : { type: 'object', additionalProperties: false };
  if (JSON.stringify(parameters).length > 10000) return null;
  const verbs = name.toLowerCase().split(/[^a-z0-9]+/);
  const readOnly = verbs.some(verb => ['get', 'list', 'read', 'lookup', 'search', 'inspect', 'find', 'fetch', 'describe', 'query'].includes(verb))
    && !verbs.some(verb => ['write', 'delete', 'send', 'update', 'create', 'execute', 'disable', 'remove', 'publish', 'command', 'unlock', 'restart'].includes(verb));
  return { name, server, description: text(source.description).slice(0, 800), parameters, readOnly };
}

async function* readEvents(stream, signal) {
  const decoder = new TextDecoder();
  let pending = '';
  let bytes = 0;
  try {
    for await (const chunk of stream) {
      signal?.throwIfAborted();
      bytes += chunk.length;
      if (bytes > 4 * 1024 * 1024) throw problem(502, 'The oMLX stream exceeded its output limit.');
      pending += decoder.decode(chunk, { stream: true });
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(pending))) {
        const event = pending.slice(0, boundary.index);
        pending = pending.slice(boundary.index + boundary[0].length);
        const body = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n');
        if (!body) continue;
        if (body === '[DONE]') return;
        yield JSON.parse(body);
      }
    }
    if (pending.trim()) throw problem(502, 'oMLX closed a partial event.');
  } finally {
    stream.destroy();
  }
}

async function collectChat(stream, { signal, onDelta } = {}) {
  const calls = new Map();
  let content = '';
  let reasoning = '';
  let usage = null;
  let finish = null;
  for await (const frame of readEvents(stream, signal)) {
    if (frame.error) throw problem(502, 'oMLX could not finish generation.');
    if (frame.usage) usage = frame.usage;
    const choice = frame.choices?.[0];
    if (!choice) continue;
    finish = choice.finish_reason || finish;
    const delta = choice.delta || {};
    const added = typeof delta.content === 'string' ? delta.content : '';
    content += added;
    reasoning += typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
    if (added) onDelta?.(added);
    for (const fragment of delta.tool_calls || []) {
      const index = fragment.index ?? 0;
      if (!Number.isInteger(index) || index < 0 || index > 20) throw problem(502, 'oMLX returned an invalid tool index.');
      const merged = calls.get(index) || { id: '', type: 'function', function: { name: '', arguments: '' } };
      merged.id += fragment.id || '';
      merged.function.name += fragment.function?.name || '';
      merged.function.arguments += fragment.function?.arguments || '';
      calls.set(index, merged);
    }
  }
  if (!finish) throw problem(502, 'oMLX ended generation before a final response.');
  const toolCalls = [...calls].sort(([left], [right]) => left - right).map(([, call]) => call);
  return {
    message: { role: 'assistant', content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) },
    reasoning, finish, usage
  };
}

class OmlxProvider {
  constructor(address, pin) {
    this.address = address;
    this.pin = pin;
    this.key = createHash('sha256').update(address + '\0' + pin).digest('hex');
  }

  async call(operation, options = {}) {
    if (!Object.hasOwn(endpoints, operation)) throw problem(400, 'Unknown oMLX operation.');
    const { data } = await request(this.address, endpoints[operation], this.pin, options);
    return data;
  }

  async capabilities({ force = false, signal, schema, modelEntries } = {}) {
    const cached = snapshots.get(this.key);
    if (!force && cached?.expires > Date.now()) return cached.value;
    const definition = schema || await identify(this.address, signal, this.pin);
    const known = Boolean(definition?.paths);
    const supports = operation => !known || Boolean(definition.paths[endpoints[operation]]);
    const optional = operation => supports(operation) ? this.call(operation, { signal }).catch(() => null) : null;
    const [listing, health, details, tools, servers] = await Promise.all([
      modelEntries ? { data: modelEntries } : this.call('models', { signal }),
      optional('health'), optional('modelDetails'), optional('mcpTools'), optional('mcpServers')
    ]);
    signal?.throwIfAborted();
    const all = Array.isArray(details?.models) ? details.models : [];
    const models = (Array.isArray(listing?.data) ? listing.data : [])
      .filter(entry => text(entry?.id) && entry.id.length <= 240 && !/[\u0000-\u001f\u007f]/.test(entry.id))
      .slice(0, 150).map(entry => readModel(entry, all));
    const chatFields = schemaEndpoint(definition, endpoints.chat);
    const capabilities = Object.fromEntries(Object.keys(endpoints).map(name => [
      name, { state: known ? (supports(name) ? 'supported' : 'unsupported') : 'unknown' }
    ]));
    const states = operations.get(this.key) || {};
    for (const name of ['search', 'fetchPage']) {
      if (states[name] && capabilities[name].state !== 'unsupported') capabilities[name].state = states[name];
    }
    capabilities.models.state = 'verified';
    if (health?.status === 'healthy') capabilities.health.state = 'verified';
    const mcpTools = (Array.isArray(tools?.tools) ? tools.tools : []).slice(0, 100).map(nativeTool).filter(Boolean);
    const mcpServers = (Array.isArray(servers?.servers) ? servers.servers : []).slice(0, 32)
      .map(server => ({ name: text(server?.name), state: text(server?.state), tools: positive(server?.tools_count) || 0 }))
      .filter(server => server.name);
    if (tools) capabilities.mcpTools.state = mcpTools.length ? 'verified' : 'unavailable';
    if (servers) capabilities.mcpServers.state = mcpServers.length ? 'verified' : 'unavailable';
    const value = {
      version: text(definition?.info?.version) || null,
      health: health?.status === 'healthy' ? 'healthy' : 'unknown',
      capabilities,
      models,
      mcp: { servers: mcpServers, tools: mcpTools },
      chatFields: Object.keys(chatFields),
      generationOptions: Object.keys(paramsFor).filter(name => Object.hasOwn(chatFields, paramsFor[name])),
      performance: {
        loadedModels: positive(details?.loaded_count ?? health?.engine_pool?.loaded_count) || 0,
        memoryBytes: positive(details?.current_model_memory ?? health?.engine_pool?.current_model_memory),
        memoryLimit: positive(details?.final_ceiling ?? health?.engine_pool?.final_ceiling)
      },
      checkedAt: new Date().toISOString()
    };
    if (snapshots.size >= 64 && !snapshots.has(this.key)) {
      const oldest = snapshots.keys().next().value;
      snapshots.delete(oldest);
      operations.delete(oldest);
    }
    snapshots.set(this.key, { expires: Date.now() + DEFAULT_CAPABILITY_TTL, value });
    return value;
  }

  remember(operation, state) {
    operations.set(this.key, { ...operations.get(this.key), [operation]: state });
    const cached = snapshots.get(this.key);
    if (cached?.value.capabilities[operation] && cached.value.capabilities[operation].state !== 'unsupported') {
      cached.value.capabilities[operation] = { state };
    }
  }

  async chat(messages, settings, capabilities, options = {}) {
    const { signal, onDelta, tools, responseFormat, toolChoice } = options;
    const fields = new Set(capabilities.chatFields);
    const native = capabilities.capabilities.chat.state !== 'unsupported';
    if (!native) throw problem(409, 'This oMLX server does not expose chat completions.');
    const stream = options.stream !== false && (!fields.size || fields.has('stream'));
    const generation = settings.generation || {};
    const selected = capabilities.models.find(model => model.id === settings.model);
    const maxTokens = Math.min(generation.maxTokens || options.maxTokens || 1024, selected?.maxTokens || 8192);
    const body = { model: settings.model, messages, max_tokens: maxTokens, stream };
    for (const [key, name] of Object.entries(paramsFor)) {
      if (key !== 'maxTokens' && fields.has(name) && generation[key] !== undefined) body[name] = generation[key];
    }
    if (fields.has('chat_template_kwargs') && selected?.thinking !== null && generation.thinking !== undefined) {
      body.chat_template_kwargs = { enable_thinking: generation.thinking };
    }
    if (stream && fields.has('stream_options')) body.stream_options = { include_usage: true };
    if (tools?.length) body.tools = tools;
    if (toolChoice && fields.has('tool_choice')) body.tool_choice = toolChoice;
    if (responseFormat && fields.has('response_format')) body.response_format = responseFormat;
    const data = await this.call('chat', {
      data: body, signal, timeout: settings.timeoutMs || 40000, responseType: stream ? 'stream' : 'json'
    });
    if (stream) return collectChat(data, { signal, onDelta });
    if (!data?.choices?.[0]?.message || data.error) throw problem(502, 'oMLX did not return a chat response.');
    const { message, finish_reason: finish } = data.choices[0];
    return { message, finish, usage: data.usage || null, reasoning: message.reasoning_content || '' };
  }
}

module.exports = { OmlxProvider, identify, endpoints, readEvents, collectChat };
