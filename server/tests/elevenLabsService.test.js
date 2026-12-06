const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { WebSocketServer } = require('ws');

function loadService(cacheRoot) {
  process.env.HOMEBRAIN_ELEVENLABS_CACHE_DIR = cacheRoot;
  const servicePath = require.resolve('../services/elevenLabsService');
  delete require.cache[servicePath];
  return require('../services/elevenLabsService');
}

test('real-time replies send only reply text and stream PCM through Eleven v4 Turbo', async (t) => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  t.after(async () => {
    for (const client of server.clients) client.terminate();
    await new Promise(resolve => server.close(resolve));
  });
  const messages = [];
  let target;
  let key;
  let peer;
  let confirmCloseFrame;
  const closeFrame = new Promise(resolve => { confirmCloseFrame = resolve; });
  server.on('connection', (socket, request) => {
    peer = socket;
    target = new URL(request.url, 'http://127.0.0.1');
    key = request.headers['xi-api-key'];
    socket.on('message', (raw) => {
      const message = JSON.parse(raw);
      messages.push(message);
      if (message.flush) socket.send(JSON.stringify({ audio: 'AQACAA==' }));
      if (message.close_socket) confirmCloseFrame();
    });
  });
  const service = require('../services/elevenLabsService');
  const baseUrl = service.baseUrl;
  t.after(() => { service.baseUrl = baseUrl; });
  service.baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  t.mock.method(service, '_getApiKey', async () => 'synthetic-key');

  const cancel = new AbortController();
  const audio = service.streamRealtimeSpeech('That equals four.', 'voice-anna', { signal: cancel.signal });
  const first = await audio.next();
  assert.deepEqual(first.value, Buffer.from([1, 0, 2, 0]));
  assert.equal(first.done, false);
  assert.equal(target.pathname, '/v1/text-to-dialogue/stream-input');
  assert.equal(target.searchParams.get('model_id'), 'eleven_v4_turbo');
  assert.equal(target.searchParams.get('output_format'), 'pcm_16000');
  assert.equal(key, 'synthetic-key');
  await closeFrame;
  assert.deepEqual(messages, [
    { voices: ['voice-anna'] },
    { inputs: [{ voice_id: 'voice-anna', text: 'That equals four.', new_turn: true }] },
    { flush: true },
    { close_socket: true }
  ]);
  const closed = once(peer, 'close');
  cancel.abort();
  assert.equal((await audio.next()).done, true);
  await closed;
});

test('real-time speech retries once before audio on a transient failure', async (t) => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const service = require('../services/elevenLabsService');
  const baseUrl = service.baseUrl;
  service.baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  t.mock.method(service, '_getApiKey', async () => 'synthetic-key');
  t.after(async () => {
    service.baseUrl = baseUrl;
    for (const client of server.clients) client.terminate();
    await new Promise(resolve => server.close(resolve));
  });

  let calls = 0;
  let firstFailure = 'busy';
  server.on('connection', socket => {
    calls += 1;
    socket.on('message', raw => {
      const message = JSON.parse(raw);
      if (message.flush) {
        if (firstFailure === 'busy') {
          firstFailure = null;
          socket.send(JSON.stringify({ error: 'Please try later', code: 'system_busy' }));
        } else if (firstFailure === 'quota') {
          socket.send(JSON.stringify({ error: 'No credits', code: 'quota_exceeded' }));
        } else {
          socket.send(JSON.stringify({ audio: 'AQACAA==' }));
        }
      }
      if (message.close_socket) {
        if (firstFailure === 'disconnect') socket.close(1011);
        else socket.send(JSON.stringify({ is_final: true }));
      }
    });
  });

  const audio = [];
  for await (const frame of service.streamRealtimeSpeech('Ready.', 'voice-henry')) audio.push(frame);
  assert.deepEqual(Buffer.concat(audio), Buffer.from([1, 0, 2, 0]));
  assert.equal(calls, 2);

  firstFailure = 'quota';
  await assert.rejects(service.streamRealtimeSpeech('Ready.', 'voice-henry').next(), { code: 'provider_rejected' });
  assert.equal(calls, 3);

  firstFailure = 'disconnect';
  const interrupted = service.streamRealtimeSpeech('Ready.', 'voice-henry');
  assert.deepEqual((await interrupted.next()).value, Buffer.from([1, 0, 2, 0]));
  await assert.rejects(interrupted.next(), { code: 'socket_closed' });
  assert.equal(calls, 4);
});

test('textToSpeechDetailed uses Eleven v3 tagged text and reuses cached audio', async (t) => {
  const cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'homebrain-elevenlabs-cache-'));
  const service = loadService(cacheRoot);
  const axios = require('axios');
  const originalPost = axios.post;
  const originalApiKey = service._getApiKey;
  const originalTagger = service._tagTextWithCodex;
  const bodies = [];
  let taggerCalls = 0;

  service._getApiKey = async () => 'test-elevenlabs-key';
  service._tagTextWithCodex = async (text) => {
    taggerCalls += 1;
    return {
      text: `[cheerfully] ${text}`,
      tagger: {
        status: 'codex',
        provider: 'codex',
        model: 'gpt-test',
        changed: true
      }
    };
  };
  axios.post = async (_url, body) => {
    bodies.push(body);
    return { data: Buffer.from(`mp3-${bodies.length}`) };
  };

  t.after(async () => {
    axios.post = originalPost;
    service._getApiKey = originalApiKey;
    service._tagTextWithCodex = originalTagger;
    await fs.rm(cacheRoot, { recursive: true, force: true });
    delete process.env.HOMEBRAIN_ELEVENLABS_CACHE_DIR;
  });

  const first = await service.textToSpeechDetailed('The security system is armed.', 'voice-hannah');
  const second = await service.textToSpeechDetailed('The security system is armed.', 'voice-hannah');

  assert.equal(first.cacheHit, false);
  assert.equal(second.cacheHit, true);
  assert.equal(bodies.length, 1);
  assert.equal(taggerCalls, 1);
  assert.equal(bodies[0].model_id, 'eleven_v3');
  assert.equal(bodies[0].text, '[cheerfully] The security system is armed.');
  assert.equal(second.audioBuffer.toString(), first.audioBuffer.toString());
  assert.equal(second.metadata.generatedText, '[cheerfully] The security system is armed.');
});

test('textToSpeechDetailed does not call Codex when text already has inline audio tags', async (t) => {
  const cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'homebrain-elevenlabs-tagged-'));
  const service = loadService(cacheRoot);
  const axios = require('axios');
  const originalPost = axios.post;
  const originalApiKey = service._getApiKey;
  const originalTagger = service._tagTextWithCodex;
  let requestBody = null;

  service._getApiKey = async () => 'test-elevenlabs-key';
  service._tagTextWithCodex = async () => {
    throw new Error('Codex should not be called for pre-tagged text');
  };
  axios.post = async (_url, body) => {
    requestBody = body;
    return { data: Buffer.from('mp3-tagged') };
  };

  t.after(async () => {
    axios.post = originalPost;
    service._getApiKey = originalApiKey;
    service._tagTextWithCodex = originalTagger;
    await fs.rm(cacheRoot, { recursive: true, force: true });
    delete process.env.HOMEBRAIN_ELEVENLABS_CACHE_DIR;
  });

  const result = await service.textToSpeechDetailed('[urgent] Please leave now.', 'voice-hannah');

  assert.equal(result.cacheHit, false);
  assert.equal(result.tagger.status, 'provided');
  assert.equal(requestBody.text, '[urgent] Please leave now.');
  assert.equal(requestBody.model_id, 'eleven_v3');
});

test('legacy model and emotion-tagging opt out keep caller voice settings intact', async (t) => {
  const cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'homebrain-elevenlabs-legacy-'));
  const service = loadService(cacheRoot);
  const axios = require('axios');
  const originalPost = axios.post;
  const originalApiKey = service._getApiKey;
  const originalTagger = service._tagTextWithCodex;
  let requestBody = null;

  service._getApiKey = async () => 'test-elevenlabs-key';
  service._tagTextWithCodex = async () => {
    throw new Error('Codex should not be called when emotionTagging=false');
  };
  axios.post = async (_url, body) => {
    requestBody = body;
    return { data: Buffer.from('mp3-legacy') };
  };

  t.after(async () => {
    axios.post = originalPost;
    service._getApiKey = originalApiKey;
    service._tagTextWithCodex = originalTagger;
    await fs.rm(cacheRoot, { recursive: true, force: true });
    delete process.env.HOMEBRAIN_ELEVENLABS_CACHE_DIR;
  });

  const result = await service.textToSpeechDetailed('Plain legacy line.', 'voice-hannah', {
    model_id: 'eleven_monolingual_v1',
    emotionTagging: false,
    cache: false,
    stability: 0,
    similarity_boost: 0.25,
    style: 0
  });

  assert.equal(result.tagger.status, 'disabled');
  assert.equal(requestBody.model_id, 'eleven_monolingual_v1');
  assert.equal(requestBody.text, 'Plain legacy line.');
  assert.deepEqual(requestBody.voice_settings, {
    stability: 0,
    similarity_boost: 0.25,
    style: 0,
    use_speaker_boost: true
  });
});

test('getVoices can require a configured ElevenLabs API key', async (t) => {
  const cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'homebrain-elevenlabs-voices-'));
  const service = loadService(cacheRoot);
  const originalApiKey = service._getApiKey;

  service._getApiKey = async () => '';

  t.after(async () => {
    service._getApiKey = originalApiKey;
    await fs.rm(cacheRoot, { recursive: true, force: true });
    delete process.env.HOMEBRAIN_ELEVENLABS_CACHE_DIR;
  });

  await assert.rejects(
    () => service.getVoices({ requireConfigured: true }),
    /ElevenLabs API key not configured/
  );

  const fallbackVoices = await service.getVoices();
  assert.equal(fallbackVoices.length > 0, true);
});

test('emotion tag sanitization rejects Codex output that changes spoken words or adds SSML', async (t) => {
  const cacheRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'homebrain-elevenlabs-sanitize-'));
  const service = loadService(cacheRoot);

  t.after(async () => {
    await fs.rm(cacheRoot, { recursive: true, force: true });
    delete process.env.HOMEBRAIN_ELEVENLABS_CACHE_DIR;
  });

  assert.equal(
    service._sanitizeTaggedText('[sad] Please leave the house.', 'Please leave now.'),
    'Please leave now.'
  );
  assert.equal(
    service._sanitizeTaggedText('[calmly] Please leave now. <break time="1s"/>', 'Please leave now.'),
    'Please leave now.'
  );
  assert.equal(
    service._sanitizeTaggedText('[urgent] Please leave now!', 'Please leave now.'),
    '[urgent] Please leave now!'
  );
});
