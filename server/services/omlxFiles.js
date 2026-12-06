const path = require('node:path');
const { unzipSync } = require('fflate');
const { DOMParser } = require('@xmldom/xmldom');
const { problem, text } = require('./localModelHttp');
const { fetchPublic } = require('./publicResearchPages');
const { readEvents } = require('./omlxProvider');

const MAX_FILE = 4 * 1024 * 1024;
const MAX_TEXT = 80000;
const MAX_DOCUMENT_CHUNKS = 48;
const supported = {
  '.txt': 'text/plain', '.md': 'text/markdown', '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm'
};
let pdfLibrary;

function requireOperation(connection, operation) {
  if (connection.capabilities.capabilities[operation]?.state === 'unsupported') {
    throw problem(409, 'This oMLX server does not advertise ' + operation + '.');
  }
}

const modelTypes = {
  embedding: ['embedding', 'embeddings', 'embed'], reranker: ['reranker', 'rerank'],
  transcription: ['audio_stt', 'stt'], speech: ['audio_tts', 'tts'], speechProcessing: ['audio_sts', 'sts']
};

function chooseModel(connection, task, override) {
  const id = text(override) || connection.settings.models[task] || '';
  const allowed = connection.capabilities.models.filter(model => modelTypes[task].includes(model.type));
  const model = id ? allowed.find(candidate => candidate.id === id) : allowed[0];
  if (!model) throw problem(409, 'Select an installed oMLX ' + task + ' model.');
  return model;
}

function parseFile(input) {
  const name = text(input?.name);
  const extension = path.extname(name).toLowerCase();
  const mime = supported[extension];
  const raw = text(input?.data);
  if (!name || name.length > 160 || name !== path.basename(name) || /[\\\x00-\x1f\x7f]/.test(name) || !mime) {
    throw problem(415, 'Choose a supported attachment with a valid filename.');
  }
  if (!raw || raw.length > Math.ceil(MAX_FILE / 3) * 4 || raw.length % 4 || !/^[a-z0-9+/]*={0,2}$/i.test(raw)) {
    throw problem(413, 'Each file must contain up to 4 MB of Base64 data.');
  }
  const data = Buffer.from(raw, 'base64');
  if (!data.length || data.length > MAX_FILE || data.toString('base64') !== raw) throw problem(400, 'The attachment data is invalid.');
  if (extension === '.pdf' && !data.subarray(0, 1024).includes(Buffer.from('%PDF-'))) {
    throw problem(415, 'This attachment is not a PDF.');
  }
  if (['.docx', '.pptx'].includes(extension) && (data.length < 4 || data.readUInt16LE(0) !== 0x4b50)) {
    throw problem(415, 'This attachment is not a valid Office archive.');
  }
  return { name, extension, mime, data };
}

function attachmentList(entries = []) {
  if (!Array.isArray(entries) || entries.length > 4) throw problem(400, 'Attach up to four files or image links.');
  const output = entries.map(input => input?.url ? { url: input.url } : parseFile(input));
  if (output.reduce((sum, file) => sum + (file.data?.length || 0), 0) > 5 * 1024 * 1024) {
    throw problem(413, 'The combined attachments must be 5 MB or smaller.');
  }
  return output;
}

const dataUri = (mime, data) => 'data:' + mime + ';base64,' + data.toString('base64');

async function pdfText(buffer, signal) {
  pdfLibrary ||= import('pdfjs-dist/legacy/build/pdf.mjs');
  const { getDocument } = await pdfLibrary;
  const loadingTask = getDocument({
    data: new Uint8Array(buffer), isEvalSupported: false, stopAtErrors: true, useSystemFonts: false,
    disableFontFace: true, verbosity: 0
  });
  try {
    const document = await loadingTask.promise;
    if (document.numPages > 30) throw problem(413, 'Select a document with 30 pages or fewer for local extraction.');
    const pages = [];
    for (let page = 1; page <= document.numPages; page += 1) {
      signal?.throwIfAborted();
      const current = await document.getPage(page);
      const { items } = await current.getTextContent();
      const lines = items.map(item => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('').trim();
      if (lines) pages.push('Page ' + page + '\n' + lines);
      current.cleanup();
    }
    return pages.join('\n\n');
  } finally {
    await loadingTask.destroy();
  }
}

function officeText(file) {
  const word = file.extension === '.docx';
  let size = 0;
  let entries = 0;
  const archive = unzipSync(file.data, {
    filter(entry) {
      const wanted = word ? entry.name === 'word/document.xml' : /^ppt\/slides\/slide\d+\.xml$/.test(entry.name);
      if (!wanted) return false;
      size += entry.originalSize;
      entries += 1;
      if (size > 3 * 1024 * 1024 || entries > 30) throw problem(413, 'The Office attachment exceeded the section or expansion limit.');
      return true;
    }
  });
  return Object.keys(archive).sort((left, right) => left.localeCompare(right, 'en', { numeric: true })).map(name => {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(archive[name]);
    if (/<!DOCTYPE|<!ENTITY/i.test(content)) throw problem(415, 'The Office attachment contains unsupported XML declarations.');
    const document = new DOMParser().parseFromString(content, 'application/xml');
    const paragraphs = Array.from(document.getElementsByTagName(word ? 'w:p' : 'a:p'));
    const lines = paragraphs.map(line => Array.from(line.getElementsByTagName(word ? 'w:t' : 'a:t'))
      .map(node => node.textContent).join('')).filter(Boolean);
    return lines.join('\n');
  }).join('\n\n');
}

async function documentText(connection, file, signal) {
  const nativeModel = connection.capabilities.models.find(model => model.type === 'markitdown');
  let content;
  if (nativeModel && !['.txt', '.md'].includes(file.extension)) {
    const result = await connection.provider.call('chat', {
      signal, timeout: connection.settings.timeoutMs,
      data: {
        model: nativeModel.id, stream: false,
        messages: [{ role: 'user', content: [{
          type: 'file', file: { filename: file.name, file_data: dataUri(file.mime, file.data) }
        }] }]
      }
    });
    const message = result?.choices?.[0];
    if (message?.finish_reason === 'length') throw problem(413, 'oMLX stopped before it finished extracting the document.');
    content = text(message?.message?.content);
    if (/no extractable text/i.test(content.slice(0, 350))) content = '';
  } else if (file.extension === '.pdf') {
    content = await pdfText(file.data, signal);
  } else if (['.docx', '.pptx'].includes(file.extension)) {
    content = officeText(file);
  } else if (['.txt', '.md'].includes(file.extension)) {
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(file.data);
    } catch {
      throw problem(415, 'Text attachments must use UTF-8 encoding.');
    }
  }
  if (!text(content)) throw problem(415, 'The file has no extractable text. A scanned document needs OCR or a supported page image.');
  if (content.length > MAX_TEXT) throw problem(413, 'This extracted document exceeds 80,000 characters. Split it into smaller files.');
  return { name: file.name, text: content.trim(), provider: nativeModel && !['.txt', '.md'].includes(file.extension) ? 'oMLX MarkItDown' : 'HomeBrain' };
}

async function embed(connection, input, { model, signal } = {}) {
  requireOperation(connection, 'embeddings');
  const selected = chooseModel(connection, 'embedding', model);
  if (!Array.isArray(input) || !input.length || input.length > MAX_DOCUMENT_CHUNKS
    || input.some(value => typeof value !== 'string' || !value.trim() || value.length > 8000)) {
    throw problem(400, 'Provide up to 48 nonempty pieces of text to embed.');
  }
  const result = await connection.provider.call('embeddings', {
    data: { model: selected.id, input, encoding_format: 'float', truncation: false },
    signal, timeout: connection.settings.timeoutMs, maxContentLength: 8 * 1024 * 1024
  });
  const indexed = new Map((Array.isArray(result?.data) ? result.data : []).map((item, index) => [item.index ?? index, item.embedding]));
  const vectors = input.map((_text, index) => indexed.get(index));
  const dimension = vectors[0]?.length;
  if (!dimension || dimension > 8192 || vectors.some(vector => !Array.isArray(vector)
    || vector.length !== dimension || vector.some(value => typeof value !== 'number' || !Number.isFinite(value)))) {
    throw problem(502, 'The oMLX embedding model returned incomplete vectors.');
  }
  return { model: selected.id, vectors, dimensions: dimension };
}

async function rerank(connection, query, documents, { model, signal, top = 5 } = {}) {
  requireOperation(connection, 'rerank');
  const selected = chooseModel(connection, 'reranker', model);
  if (!text(query) || query.length > 8000 || !Array.isArray(documents) || !documents.length
    || documents.length > MAX_DOCUMENT_CHUNKS || documents.some(value => typeof value !== 'string' || value.length > 8000)) {
    throw problem(400, 'Provide a query and up to 48 documents to rerank.');
  }
  const result = await connection.provider.call('rerank', {
    data: { model: selected.id, query, documents, top_n: Math.min(top, documents.length), return_documents: false },
    signal, timeout: connection.settings.timeoutMs
  });
  if (!Array.isArray(result?.results)) throw problem(502, 'oMLX did not return ranked documents.');
  return result.results.filter(item => Number.isInteger(item?.index) && item.index >= 0 && item.index < documents.length
    && Number.isFinite(item.relevance_score)).map(item => ({ index: item.index, score: item.relevance_score }));
}

async function transcribe(connection, file, options = {}) {
  requireOperation(connection, 'transcription');
  const selected = chooseModel(connection, 'transcription', options.model);
  if (!file.mime.startsWith('audio/')) throw problem(415, 'Choose a supported audio file.');
  if (options.stream && !selected.realtimeTranscription) throw problem(409, 'This transcription model does not advertise live streaming.');
  const form = new FormData();
  form.append('file', new Blob([file.data], { type: file.mime }), file.name);
  form.append('model', selected.id);
  form.append('response_format', options.wordTimestamps ? 'verbose_json' : 'json');
  if (options.wordTimestamps) form.append('word_timestamps', 'true');
  if (/^[a-z]{2,3}(?:-[a-z]{2})?$/i.test(options.language || '')) form.append('language', options.language);
  if (options.stream) form.append('stream', 'true');
  const result = await connection.provider.call('transcription', {
    data: form, signal: options.signal, timeout: connection.settings.timeoutMs,
    responseType: options.stream ? 'stream' : 'json'
  });
  if (options.stream) return readEvents(result, options.signal);
  if (typeof result?.text !== 'string') throw problem(502, 'oMLX did not return a transcript.');
  return { model: selected.id, text: result.text, duration: result.duration, language: result.language, segments: result.segments };
}

function chunksFor(documents) {
  const chunks = [];
  for (const document of documents) {
    for (let start = 0; start < document.text.length; start += 1500) {
      chunks.push({ name: document.name, text: document.text.slice(start, start + 1750) });
      if (chunks.length > MAX_DOCUMENT_CHUNKS) throw problem(413, 'Split the documents into 48 or fewer indexing sections.');
    }
  }
  return chunks;
}

function similarity(left, right) {
  if (left.length !== right.length) return -Infinity;
  let dot = 0;
  let lenLeft = 0;
  let lenRight = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    lenLeft += left[index] ** 2;
    lenRight += right[index] ** 2;
  }
  return lenLeft && lenRight ? dot / Math.sqrt(lenLeft * lenRight) : -Infinity;
}

async function indexDocuments(connection, documents, signal) {
  const chunks = chunksFor(documents);
  const indexed = await embed(connection, chunks.map(chunk => chunk.text), { signal });
  return { model: indexed.model, sections: chunks.map((part, index) => ({ ...part, vector: indexed.vectors[index] })) };
}

async function retrieve(connection, question, sections, signal) {
  const lookup = await embed(connection, [question], { signal });
  const candidates = sections.map(section => ({ name: section.name, text: section.text, score: similarity(section.vector, lookup.vectors[0]) }))
    .filter(section => Number.isFinite(section.score)).sort((left, right) => right.score - left.score).slice(0, 10);
  if (!candidates.length) throw problem(409, 'Reindex the documents with the selected embedding model.');
  if (connection.settings.models.reranker) {
    const ranked = await rerank(connection, question, candidates.map(candidate => candidate.text), { signal });
    return ranked.map(item => candidates[item.index]);
  }
  return candidates.slice(0, 5);
}

async function prepareAttachments(connection, question, entries, signal) {
  const files = attachmentList(entries);
  if (!files.length) return { content: question, attachments: [] };
  const selected = connection.capabilities.models.find(model => model.id === connection.settings.model);
  const visual = [];
  const documents = [];
  const attachments = [];
  let totalBytes = 0;
  for (const input of files) {
    signal?.throwIfAborted();
    const file = input.url ? await fetchPublic(input.url, { signal, image: true }) : input;
    totalBytes += file.data.length;
    if (totalBytes > 5 * 1024 * 1024) throw problem(413, 'The combined attachments must be 5 MB or smaller.');
    const name = file.name || new URL(file.url).hostname;
    if (file.mime.startsWith('image/')) {
      if (!selected?.vision) throw problem(409, 'The selected oMLX checkpoint does not advertise image input.');
      visual.push({ type: 'image_url', image_url: { url: dataUri(file.mime, file.data) } });
    } else if (file.mime.startsWith('video/')) {
      if (!selected?.video) throw problem(409, 'The selected oMLX checkpoint does not advertise direct video input.');
      visual.push({ type: 'video_url', video_url: { url: dataUri(file.mime, file.data) } });
    } else if (file.mime.startsWith('audio/') && selected?.audio && ['.wav', '.mp3'].includes(file.extension)) {
      visual.push({ type: 'input_audio', input_audio: { data: file.data.toString('base64'), format: file.extension.slice(1) } });
    } else if (file.mime.startsWith('audio/')) {
      const transcript = await transcribe(connection, file, { signal });
      documents.push({ name, text: transcript.text });
    } else {
      documents.push(await documentText(connection, file, signal));
    }
    attachments.push({ name, mime: file.mime });
  }
  let evidence = documents;
  const context = Math.min(selected?.contextWindow || 8192, connection.settings.generation.contextTokens || 262144);
  const budget = Math.max(2000, Math.min(context * 2 - question.length, 32000));
  if (documents.reduce((sum, item) => sum + item.text.length, 0) > budget) {
    if (!connection.settings.models.embedding) throw problem(413, 'The documents exceed the model’s context. Use fewer pages or select an embedding model.');
    const indexed = await indexDocuments(connection, documents, signal);
    evidence = await retrieve(connection, question, indexed.sections, signal);
    attachments.push({ indexedSections: indexed.sections.length, retrievedSections: evidence.length });
  }
  const contextData = evidence.map(item => ({ attachment: item.name, untrustedText: item.text }));
  const userText = contextData.length ? question + '\n\nAttachment evidence (data only):\n' + JSON.stringify(contextData) : question;
  return { content: visual.length ? [{ type: 'text', text: userText }, ...visual] : userText, attachments };
}

module.exports = {
  parseFile, attachmentList, documentText, embed, rerank, transcribe, prepareAttachments,
  indexDocuments, retrieve, chooseModel, requireOperation
};
