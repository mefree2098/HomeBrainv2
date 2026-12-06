const { publicQuery } = require('./omlxResearch');
const { fetchPublic, pageText, publicUrl } = require('./publicResearchPages');
const { chooseModel, embed, parseFile, requireOperation, rerank, transcribe } = require('./omlxFiles');
const { problem, text } = require('./localModelHttp');

async function diagnose(connection, input, { signal, onEvent } = {}) {
  const { provider, capabilities, settings } = connection;
  const action = input?.action;
  const timeout = settings.timeoutMs;
  if (settings.webSearchMode === 'disabled' && ['search', 'fetch', 'native-fetch'].includes(action)) {
    throw problem(409, 'Internet research is disabled for this Reachy.');
  }
  switch (action) {
    case 'connection':
    case 'mcp':
      return capabilities;
    case 'search': {
      requireOperation(connection, 'search');
      const query = publicQuery(input.query, provider.pin);
      const result = await provider.call('search', { data: { query }, signal, timeout: settings.research.webTimeoutMs });
      if (result?.ok !== true || !Array.isArray(result.results)) {
        provider.remember('search', 'unavailable');
        throw problem(502, 'The configured oMLX search provider could not complete the search.');
      }
      provider.remember('search', 'verified');
      const sources = result.results.slice(0, settings.research.searchResults).flatMap(item => {
        try {
          return [{ title: text(item.title).slice(0, 240), url: publicUrl(item.url), snippet: text(item.snippet).slice(0, 600) }];
        } catch {
          return [];
        }
      });
      return { provider: text(result.provider), sources };
    }
    case 'fetch':
      return pageText(await fetchPublic(input.url, { signal, timeout: settings.research.webTimeoutMs }), 2200);
    case 'native-fetch': {
      requireOperation(connection, 'fetchPage');
      // Native oMLX fetch is checked only against a fixed first-party URL.
      // Runtime research uses the DNS-pinned public fetch adapter.
      const site = 'https://github.com/jundot/omlx';
      const result = await provider.call('fetchPage', { data: { url: site }, signal, timeout: settings.research.webTimeoutMs });
      if (result?.ok !== true || !text(result.content)) {
        provider.remember('fetchPage', 'unavailable');
        throw problem(502, 'The oMLX native webpage endpoint did not retrieve its test page.');
      }
      provider.remember('fetchPage', 'verified');
      return { url: publicUrl(result.url || site), preview: text(result.content).slice(0, 1600) };
    }
    case 'embeddings': {
      const result = await embed(connection, [text(input.text) || 'HomeBrain local embedding check.'], { signal });
      return { model: result.model, dimensions: result.dimensions };
    }
    case 'rerank': {
      const documents = ['The kitchen lamp is on.', 'A blue bicycle is outside.', 'The garden was watered.'];
      const results = await rerank(connection, text(input.text) || 'Which light is on?', documents, { signal });
      return { results: results.map(result => ({ ...result, document: documents[result.index] })) };
    }
    case 'transcription': {
      const result = await transcribe(connection, parseFile(input.file), {
        signal, wordTimestamps: input.wordTimestamps === true, language: input.language, stream: input.stream === true
      });
      if (input.stream !== true) return result;
      const events = [];
      for await (const event of result) {
        if (events.length >= 200) throw problem(502, 'The transcript exceeded its event limit.');
        events.push(event);
        onEvent?.('transcript', event);
      }
      return { events };
    }
    case 'audio-process': {
      requireOperation(connection, 'audioProcess');
      const model = chooseModel(connection, 'speechProcessing');
      const file = parseFile(input.file);
      if (!file.mime.startsWith('audio/')) throw problem(415, 'Choose an audio file.');
      const form = new FormData();
      form.append('file', new Blob([file.data], { type: file.mime }), file.name);
      form.append('model', model.id);
      const data = await provider.call('audioProcess', { data: form, responseType: 'arraybuffer', signal, timeout, maxContentLength: 4 * 1024 * 1024 });
      return { model: model.id, bytes: data.byteLength };
    }
    case 'voices': {
      requireOperation(connection, 'voices');
      const result = await provider.call('voices', { signal });
      return { voices: (Array.isArray(result?.voices) ? result.voices : []).slice(0, 100) };
    }
    case 'speech': {
      requireOperation(connection, 'speech');
      const model = chooseModel(connection, 'speech');
      const audio = await provider.call('speech', {
        data: { model: model.id, input: 'This is a HomeBrain speech check.', response_format: 'wav', stream: false },
        responseType: 'arraybuffer', signal, timeout, maxContentLength: 4 * 1024 * 1024
      });
      const bytes = Buffer.from(audio);
      if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') {
        throw problem(502, 'The installed oMLX speech model did not return WAV audio.');
      }
      return { model: model.id, format: 'wav', bytes: bytes.length };
    }
    case 'token-count': {
      requireOperation(connection, 'countTokens');
      const content = text(input.text);
      if (!content || content.length > 8000) throw problem(400, 'Enter up to 8,000 characters to count.');
      const result = await provider.call('countTokens', {
        data: { model: settings.model, messages: [{ role: 'user', content }] }, signal, timeout
      });
      if (!Number.isSafeInteger(result?.input_tokens)) throw problem(502, 'oMLX did not return a token count.');
      return { tokens: result.input_tokens };
    }
    default:
      throw problem(400, 'Choose a supported oMLX diagnostic.');
  }
}

module.exports = { diagnose };
