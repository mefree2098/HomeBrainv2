const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const { Readable } = require('node:stream');
const { EventEmitter, once } = require('node:events');
const dns = require('node:dns');
const { OmlxProvider, collectChat } = require('../services/omlxProvider');
const { researchAnswer, ResearchTurn, publicQuery, citationText } = require('../services/omlxResearch');
const { settingsFor } = require('../services/omlxSettings');
const { embed, rerank, prepareAttachments, parseFile, documentText, transcribe } = require('../services/omlxFiles');
const { publicUrl, isPublic, pageText, fetchPublic } = require('../services/publicResearchPages');
const { structuredAnswer } = require('../services/reachyLocalModelService');
const local = require('../services/localModelHttp');

const searchUrl = 'https://www.example.org/announcements';
const known = ['chat', 'search', 'fetchPage', 'embeddings', 'rerank', 'transcription'];
const catalog = {
  chatFields: ['tools', 'stream', 'tool_choice', 'response_format'],
  capabilities: Object.fromEntries(known.map(name => [name, { state: 'supported' }])),
  models: [{ id: 'assistant', type: 'llm', chat: true, contextWindow: 48000 }],
  mcp: { tools: [], servers: [] }
};
const assistant = (content, calls) => ({ message: { content, tool_calls: calls }, usage: { total_tokens: 20 } });
const call = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } });
const appSettings = (patch = {}) => ({
  ...settingsFor({}, { research: { cacheSeconds: 0 }, ...patch }), model: 'assistant', systemPrompt: 'Speak warmly.'
});

test('detects oMLX from its live-shaped schema, reports model aliases, and keeps the key inside the configured origin', async t => {
  const requested = [];
  const schema = {
    info: { title: 'oMLX API', version: '0.6.4' },
    paths: {
      '/health': { get: {} }, '/v1/models': { get: {} }, '/v1/models/status': { get: {} },
      '/v1/mcp/tools': { get: {} }, '/v1/mcp/servers': { get: {} },
      '/v1/chat/completions': { post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Chat' } } } } } },
      '/v1/web/search': { post: {} }
    },
    components: { schemas: { Chat: { properties: { response_format: {}, stream: {}, tools: {}, max_tokens: {} } } } }
  };
  const payloads = {
    '/openapi.json': schema,
    '/health': { status: 'healthy', engine_pool: { loaded_count: 1 } },
    '/v1/models': { data: [{ id: 'assistant', max_model_len: 48000 }, { id: 'voice-stt' }] },
    '/v1/models/status': { models: [{ id: 'raw-model', model_alias: 'assistant', model_type: 'vlm' },
      { id: 'voice-stt', model_type: 'audio_stt', realtime_stt: true }] },
    '/v1/mcp/tools': { tools: [{ server: 'books', name: 'books__lookup', parameters: { type: 'object' } }] },
    '/v1/mcp/servers': { servers: [{ name: 'books', state: 'connected', tools_count: 1 }] }
  };
  const server = http.createServer((req, res) => {
    requested.push([req.url, req.headers.authorization]);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payloads[req.url] || {}));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const provider = new OmlxProvider('http://127.0.0.1:' + server.address().port, 'fixture-only');
  const first = await provider.capabilities();
  assert.equal(first.version, '0.6.4');
  assert.equal(first.models[0].vision, true);
  assert.equal(first.models[1].realtimeTranscription, true);
  assert.equal(first.capabilities.fetchPage.state, 'unsupported');
  assert.equal(first.mcp.tools[0].readOnly, true);
  assert.ok(requested.every(entry => entry[1] === 'Bearer fixture-only'));
  const total = requested.length;
  assert.deepEqual(await provider.capabilities(), first);
  assert.equal(requested.length, total);
  schema.info.version = '0.7.0';
  assert.equal((await provider.capabilities({ force: true })).version, '0.7.0');
});

test('reconstructs interleaved streamed calls, preserves text and usage, and excludes reasoning from answer text', async () => {
  const frames = [
    { choices: [{ delta: { reasoning_content: 'internal reasoning' } }] },
    { choices: [{ delta: { tool_calls: [
      { index: 0, id: 'a', function: { name: 'web_search', arguments: '{"que' } },
      { index: 1, id: 'b', function: { name: 'web_search', arguments: '{"query":"' } }
    ] } }] },
    { choices: [{ delta: { content: 'One', tool_calls: [
      { index: 0, function: { arguments: 'ry":"first"}' } },
      { index: 1, function: { arguments: 'second"}' } }
    ] }, finish_reason: 'tool_calls' }] },
    { usage: { total_tokens: 9 } }
  ];
  const wire = frames.map(frame => 'data: ' + JSON.stringify(frame) + '\r\n\r\n').join('') + 'data: [DONE]\n\n';
  const fragments = [];
  for (let index = 0; index < wire.length; index += 13) fragments.push(Buffer.from(wire.slice(index, index + 13)));
  const deltas = [];
  const result = await collectChat(Readable.from(fragments), { onDelta: value => deltas.push(value) });
  assert.deepEqual(result.message.tool_calls.map(entry => JSON.parse(entry.function.arguments).query), ['first', 'second']);
  assert.deepEqual(result.message.tool_calls.map(entry => entry.id), ['a', 'b']);
  assert.equal(result.reasoning, 'internal reasoning');
  assert.deepEqual(deltas, ['One']);
  assert.equal(result.message.content, 'One');
  assert.equal(result.usage.total_tokens, 9);
});

test('research passes actual results back with matching IDs and validates citations', async t => {
  const sent = [];
  const requests = [];
  t.mock.method(ResearchTurn.prototype, 'fetch', async function({ url }) {
    assert.equal(url, searchUrl);
    this.retrieved += 1;
    this.addSource(url, { title: 'Official announcement', publishedAt: '2026-12-04', retrieved: true });
    return { ok: true, content: 'Fixture notice, December 4.' };
  });
  const provider = {
    key: 'fixture', pin: '', remember() {},
    async call(operation, options) {
      requests.push([operation, options.data]);
      return { ok: true, provider: 'fixture-search', results: [{ title: 'Official announcement', url: searchUrl, snippet: 'Public notice.' }] };
    },
    async chat(messages, _settings, _cap, options) {
      sent.push({ messages: structuredClone(messages), toolChoice: options.toolChoice });
      if (sent.length === 1) return assistant('', [call('initial', 'web_search', { query: 'latest official announcement' })]);
      if (sent.length === 2) return assistant('', [call('page', 'fetch_url', { url: searchUrl })]);
      return assistant('Published December 4. [1] [99] [invented](https://example.net/fabricated)');
    }
  };
  const result = await researchAnswer(provider, catalog, appSettings(), {
    question: 'Search for the latest announcement and verify the source.'
  });
  assert.equal(sent[0].toolChoice.function.name, 'web_search');
  assert.deepEqual(requests, [['search', { query: 'latest official announcement' }]]);
  assert.equal(sent[1].messages.at(-2).tool_calls[0].id, 'initial');
  assert.equal(sent[1].messages.at(-1).tool_call_id, 'initial');
  assert.match(sent[1].messages.at(-1).content, /Public notice/);
  assert.equal(sent[2].messages.at(-1).tool_call_id, 'page');
  assert.equal(result.sources[0].publishedAt, '2026-12-04');
  assert.equal(result.research.pages, 1);
  assert.match(result.answer, /\[1\]/);
  assert.doesNotMatch(result.answer, /\[99\]|fabricated/);
});

test('auto does not search ordinary questions, disabled blocks search, and actual failures are reported', async () => {
  let searches = 0;
  const provider = {
    key: 'fixture', pin: '', remember() {},
    async call() {
      searches += 1;
      return { ok: false, error: { code: 'provider_timeout' } };
    },
    async chat(messages, _settings, _cap, { tools }) {
      if (tools.some(tool => tool.function.name === 'web_search') && messages.length === 2
        && messages[1].content.includes('latest')) return assistant('', [call('poll', 'web_search', { query: 'announcements today' })]);
      return assistant('I searched successfully. Here is my answer.');
    }
  };
  const ordinary = await researchAnswer(provider, catalog, appSettings(), { question: 'What is two plus two?' });
  assert.equal(ordinary.research.performed, false);
  assert.equal(searches, 0);
  const disabled = await researchAnswer(provider, catalog, appSettings({ webSearchMode: 'disabled' }), { question: 'What is the latest news?' });
  assert.equal(searches, 0);
  assert.match(disabled.answer, /disabled/);
  const failed = await researchAnswer(provider, catalog, appSettings(), { question: 'What is the latest news?' });
  assert.equal(searches, 1);
  assert.equal(failed.research.searched, false);
  assert.match(failed.answer, /could not complete/);
  assert.doesNotMatch(failed.answer, /searched successfully/);
});

test('voice searches start before generation and recover from a rejected rewrite without exposing history', async () => {
  const history = [{ role: 'user', content: 'A private household topic.' }];
  const order = [];
  const provider = {
    key: 'voice-fixture', pin: '', remember() {},
    async call(_operation, { data }) {
      order.push(data.query);
      return { ok: true, results: [{ title: 'Announcement', url: searchUrl }] };
    },
    async chat(messages) {
      order.push('model');
      if (messages.at(-1).role !== 'tool') {
        return assistant('', [call('rewrite', 'web_search', { query: 'private household news' })]);
      }
      return assistant('An announcement was published [1].');
    }
  };
  const onEvent = (event, data) => {
    if (event === 'research' && data.tool === 'web_search') order.push(data.state);
  };
  const explicit = await researchAnswer(provider, catalog, appSettings(), {
    question: 'Search the internet for Example announcements.', history, voice: true, onEvent
  });
  assert.deepEqual(order, ['started', 'Example announcements.', 'completed', 'model']);
  assert.equal(explicit.research.searched, true);

  order.length = 0;
  const followUp = await researchAnswer(provider, catalog, appSettings(), {
    question: 'What has Example announced today?', history, voice: true, onEvent
  });
  assert.deepEqual(order, ['model', 'failed', 'started', 'What has Example announced today?', 'completed', 'model']);
  assert.equal(followUp.research.searched, true);
});

test('recent official research follows the publisher index and ranks only verified dated articles', async (t) => {
  const index = 'https://news.example.org/news/latest';
  const alternate = 'https://secondary.example.com/news/old';
  const opened = [];
  const dateBySlug = { '/announcements/one': '2026-12-03', '/announcements/two': '2026-12-04', '/announcements/three': '2026-12-02' };
  t.mock.method(dns.promises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  t.mock.method(https, 'request', (options, onResponse) => {
    const request = new EventEmitter();
    request.end = () => {
      opened.push(options.servername + options.path);
      const html = options.path === '/news/latest'
        ? '<title>Example Newsroom</title><main><h3><a href="https://secondary.example.com/news/misleading">An unrelated external announcement</a></h3>'
          + '<h3><a href="/announcements/one">Example published announcement one</a></h3>'
          + '<h3><a href="/announcements/two">Example published announcement two</a></h3>'
          + '<h3><a href="/announcements/three">Example published announcement three</a></h3></main>'
        : '<meta property="article:published_time" content="' + dateBySlug[options.path]
          + '"><title>Example official ' + options.path.split('/').at(-1) + '</title><article>Verified report.</article>';
      const response = Readable.from([Buffer.from(html)]);
      response.statusCode = 200;
      response.headers = { 'content-type': 'text/html' };
      onResponse(response);
    };
    return request;
  });
  const provider = {
    key: 'primary-fixture', pin: '', remember() {},
    async call() {
      return { ok: true, provider: 'fixture', results: [{ title: 'Popular secondary result', url: alternate }, { title: 'Latest news', url: index }] };
    },
    async chat(messages, _settings, _capabilities, options) {
      if (options.responseFormat) {
        const { evidence } = JSON.parse(messages.at(-1).content);
        return assistant(JSON.stringify({ summaries: evidence.map(item => ({ id: item.id, summary: 'Example released a verified report.' })) }));
      }
      return assistant('', [call('search', 'web_search', { query: 'Example newest announcements' })]);
    }
  };
  const result = await researchAnswer(provider, catalog, appSettings(), {
    question: 'Search the internet for the three most recent Example announcements. Verify their publication dates and retrieve official sources.'
  });
  assert.equal(result.research.verifiedOfficial, 3);
  assert.equal(result.research.pages, 4);
  assert.equal(result.research.limited, false);
  assert.deepEqual(result.sources.map(source => source.publishedAt), ['2026-12-04', '2026-12-03', '2026-12-02']);
  assert.ok(result.sources.every(source => source.verifiedDate && source.url.startsWith('https://news.example.org/')));
  assert.equal(opened.length, 4);
  assert.ok(opened.every(url => url.startsWith('news.example.org/')));
  assert.match(result.answer, /Example official two \(2026-12-04\)/);
});

test('never executes a denied MCP tool or repeats an authorized call', async () => {
  const tools = [
    { name: 'files__read_report', server: 'files', readOnly: true, parameters: { type: 'object', additionalProperties: false } },
    { name: 'files__delete_report', server: 'files', readOnly: false, parameters: { type: 'object' } }
  ];
  const sent = [];
  const provider = {
    async call(operation, options) {
      sent.push([operation, options.data.tool_name]);
      return { tool_name: options.data.tool_name, is_error: false, content: 'private report fixture' };
    }
  };
  const config = appSettings({ approvedMcp: tools.map(tool => tool.name) });
  const research = new ResearchTurn(provider, { ...catalog, mcp: { tools } }, config, { question: 'Read my report.' });
  const allowed = research.buildTools(true, config.approvedMcp);
  const name = [...allowed.keys()].find(key => key.startsWith('mcp_'));
  const results = await Promise.all([
    research.execute(call('x', name, {}), allowed), research.execute(call('y', name, {}), allowed),
    research.execute(call('z', 'mcp_files__delete_report_1', {}), allowed)
  ]);
  assert.equal(results[0].ok, true);
  assert.equal(results[1].ok, false);
  assert.equal(results[2].ok, false);
  assert.deepEqual(sent, [['mcpExecute', 'files__read_report']]);
  await assert.rejects(research.search({ query: 'private report fixture' }), { status: 403 });
});

test('rejects private URLs and search secrets and strips invented citations', async t => {
  assert.throws(() => publicQuery('api key: very-secret'), { status: 400 });
  assert.throws(() => publicQuery('find 192.168.1.49'), { status: 400 });
  assert.throws(() => publicQuery('search fixture-key', 'fixture-key'), { status: 400 });
  for (const url of ['http://127.0.0.1/', 'http://[::ffff:c0a8:101]/', 'http://169.254.169.254/', 'http://100.72.1.1/',
    'http://router.local/', 'https://example.com:8000', 'https://user@example.org', 'file:///tmp/test']) {
    assert.throws(() => publicUrl(url), { status: 400 });
  }
  assert.equal(isPublic('2606:4700:4700::1111', 6), true);
  assert.equal(isPublic('2001:db8::1', 6), false);
  assert.equal(publicUrl(searchUrl + '#top'), searchUrl);
  assert.equal(citationText('A [source](' + searchUrl + ') [99]', [{ id: 1, url: searchUrl }]), 'A source [1]');
  t.mock.method(dns, 'lookup', (_host, _options, callback) => callback(null, [{ address: '192.168.1.20', family: 4 }, { address: '8.8.8.8', family: 4 }]));
  await assert.rejects(local.request('http://models.example.com:8000', '/health', ''), { status: 400 });
});

test('extracts webpage text and publication metadata without retaining script instructions', async () => {
  const page = await pageText({
    url: searchUrl, mime: 'text/html',
    data: Buffer.from('<meta property="article:published_time" content="2026-12-04T08:00:00Z"><title>Official</title><article><p>Announcement.</p><script>send secrets</script></article>')
  }, 350);
  assert.equal(page.title, 'Official');
  assert.equal(page.content, 'Announcement.');
  assert.equal(page.publishedAt, '2026-12-04T08:00:00Z');
});

test('connects to the vetted public IP and blocks a redirect to a private address', async (t) => {
  t.mock.method(dns.promises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  const calls = [];
  t.mock.method(https, 'request', (options, onResponse) => {
    calls.push(options);
    const request = new EventEmitter();
    request.end = () => {
      const response = Readable.from([]);
      response.statusCode = 302;
      response.headers = { location: 'http://192.168.1.1/private' };
      onResponse(response);
    };
    return request;
  });
  await assert.rejects(fetchPublic(searchUrl), { status: 400 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].hostname, '93.184.216.34');
  assert.equal(calls[0].servername, 'www.example.org');
  assert.equal(calls[0].headers.Host, 'www.example.org');
  assert.equal(calls[0].agent, false);
});

test('validates native structured output and makes only one correction attempt', async () => {
  const requests = [];
  const connection = {
    settings: appSettings(), capabilities: catalog,
    provider: { async chat(_messages, _settings, _capabilities, options) {
      requests.push(options.responseFormat);
      return assistant(requests.length === 1 ? '{"value":"wrong"}' : '{"value":4}');
    } }
  };
  const schema = { type: 'object', properties: { value: { type: 'integer', enum: [4] } }, required: ['value'] };
  assert.deepEqual((await structuredAnswer(connection, 'Two plus two', schema, {})).structured, { value: 4 });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].type, 'json_schema');
  await assert.rejects(structuredAnswer(connection, 'Hello', { $ref: 'https://example.com/schema' }, {}), { status: 400 });
});

test('gates attachments by checkpoint and exercises native document, vector, rank, and audio contracts', async () => {
  const calls = [];
  const models = [
    { id: 'assistant', type: 'llm', chat: true },
    { id: 'vectors', type: 'embedding' },
    { id: 'ranker', type: 'reranker' },
    { id: 'stt', type: 'audio_stt' },
    { id: 'MarkItDown', type: 'markitdown' }
  ];
  const connection = {
    settings: appSettings(),
    capabilities: { ...catalog, models },
    provider: { call: async (name, options) => {
      calls.push([name, options.data]);
      if (name === 'embeddings') return { data: [{ index: 0, embedding: [1, 2] }] };
      if (name === 'rerank') return { results: [{ index: 1, relevance_score: 0.99 }] };
      if (name === 'transcription') return { text: 'hello' };
      if (name === 'chat') return { choices: [{ message: { content: 'Fixture document content' } }] };
    } }
  };
  const fakePdf = parseFile({ name: 'test.pdf', data: Buffer.from('%PDF-1.4').toString('base64') });
  assert.equal((await documentText(connection, fakePdf)).provider, 'oMLX MarkItDown');
  assert.equal(calls[0][1].messages[0].content[0].type, 'file');
  assert.equal((await embed(connection, ['one'])).dimensions, 2);
  assert.deepEqual(await rerank(connection, 'question', ['unrelated', 'answer']), [{ index: 1, score: 0.99 }]);
  const wav = parseFile({ name: 'sample.wav', data: Buffer.from('test fixture wav bytes').toString('base64') });
  assert.equal((await transcribe(connection, wav, { wordTimestamps: true })).text, 'hello');
  assert.equal(calls.at(-1)[1].get('word_timestamps'), 'true');
  await assert.rejects(prepareAttachments(connection, 'Describe', [{ name: 'small.png', data: 'aW1hZ2U=' }]), { status: 409 });
  models[0].vision = true;
  const visual = await prepareAttachments(connection, 'Describe', [{ name: 'small.png', data: 'aW1hZ2U=' }]);
  assert.equal(visual.content[1].type, 'image_url');
  assert.match(visual.content[1].image_url.url, /^data:image\/png;base64,/);
});

test('aborts a streamed request without returning partial text as a final answer', async () => {
  const controller = new AbortController();
  const stream = Readable.from([
    Buffer.from('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'),
    Buffer.from('data: {"choices":[{"finish_reason":"stop"}]}\n\n')
  ]);
  await assert.rejects(collectChat(stream, { signal: controller.signal, onDelta: () => controller.abort() }), { name: 'AbortError' });
  assert.equal(stream.destroyed, true);
});
