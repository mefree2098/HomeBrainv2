const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const { BlockList, isIP } = require('node:net');
const { problem, text } = require('./localModelHttp');

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) nonPublic.addSubnet(network, prefix, 'ipv4');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  nonPublic.addSubnet(network, prefix, 'ipv6');
}
const redirectStatus = new Set([301, 302, 303, 307, 308]);
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const pageTypes = new Set(['text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown']);
const MAX_BYTES = 2 * 1024 * 1024;

function isPublic(address, family) {
  if (isIP(address) !== family) return false;
  if (family === 4) return !nonPublic.check(address, 'ipv4');
  return family === 6 && publicV6.check(address, 'ipv6') && !nonPublic.check(address, 'ipv6');
}

function publicUrl(value) {
  const raw = text(value);
  let url;
  try {
    if (raw.length > 2048 || /[\u0000-\u0020\\]/.test(raw)) throw new Error();
    url = new URL(raw);
  } catch {
    throw problem(400, 'Use a valid public HTTPS or HTTP URL.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port
    || (family ? !isPublic(host, family) : (!host.includes('.') || /(?:^|\.)(localhost|local|internal|test)$/.test(host)))) {
    throw problem(400, 'This URL does not identify a public web resource.');
  }
  url.hash = '';
  return url.href;
}

async function fetchPublic(value, { signal, timeout = 12000, image = false } = {}) {
  let url = publicUrl(value);
  const deadline = AbortSignal.timeout(timeout);
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
  for (let hop = 0; hop <= 4; hop += 1) {
    active.throwIfAborted();
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    const family = isIP(host);
    const addresses = family ? [{ address: host, family }] : await dns.lookup(host, { all: true });
    active.throwIfAborted();
    if (!addresses.length || addresses.some(record => !isPublic(record.address, record.family))) {
      throw problem(400, 'The webpage resolves to a private or special-use address.');
    }
    const response = await requestPublicAddress(parsed, addresses, active, image);
    if (redirectStatus.has(response.status) && response.headers.location) {
      url = publicUrl(new URL(response.headers.location, url).href);
      continue;
    }
    if (response.status !== 200) throw problem(502, 'The public website returned HTTP ' + response.status + '.');
    const mime = text(response.headers['content-type']).split(';')[0].toLowerCase();
    if (!(image ? imageTypes : pageTypes).has(mime)) throw problem(415, 'The public resource has an unsupported format.');
    return { url, mime, data: Buffer.from(response.data) };
  }
  throw problem(502, 'The webpage returned too many redirects.');
}

async function requestPublicAddress(url, addresses, signal, image) {
  const secure = url.protocol === 'https:';
  const originalHost = url.hostname.replace(/^\[|\]$/g, '');
  let lastError;
  for (const address of [...addresses].sort((left, right) => left.family - right.family).slice(0, 3)) {
    signal.throwIfAborted();
    try {
      return await new Promise((resolve, reject) => {
        // The socket destination is an already-vetted IP. The public hostname
        // is used only for HTTP virtual hosting and certificate verification.
        const request = (secure ? https : http).request({
          hostname: address.address,
          family: address.family,
          port: secure ? 443 : 80,
          method: 'GET',
          path: url.pathname + url.search,
          agent: false,
          ...(secure && !isIP(originalHost) ? { servername: originalHost } : {}),
          signal,
          headers: {
            Host: url.host,
            Accept: image ? 'image/png,image/jpeg,image/webp,image/gif' : 'text/html,text/plain,text/markdown',
            'Accept-Encoding': 'identity',
            'User-Agent': 'HomeBrainResearch/1.0'
          }
        }, response => {
          void readPublicResponse(response).then(resolve, reject);
        });
        request.once('error', reject);
        request.end();
      });
    } catch (error) {
      if (signal.aborted || error.status) throw error;
      lastError = error;
    }
  }
  throw problem(502, lastError?.code === 'ETIMEDOUT' ? 'The public website did not respond in time.' : 'Could not reach the public website.');
}

async function readPublicResponse(response) {
  const result = { status: response.statusCode, headers: response.headers };
  if (result.status !== 200) {
    response.destroy();
    return result;
  }
  try {
    const encoding = text(response.headers['content-encoding']).toLowerCase();
    if (encoding && encoding !== 'identity') throw problem(415, 'The public website used an unsupported content encoding.');
    if (Number(response.headers['content-length']) > MAX_BYTES) throw problem(413, 'The public response exceeded 2 MB.');
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > MAX_BYTES) throw problem(413, 'The public response exceeded 2 MB.');
      chunks.push(chunk);
    }
    return { ...result, data: Buffer.concat(chunks, size) };
  } catch (error) {
    response.destroy();
    throw error;
  }
}

const skipped = new Set(['script', 'style', 'svg', 'noscript', 'nav', 'footer', 'aside', 'template', 'form']);
const blocks = new Set(['p', 'div', 'li', 'tr', 'section', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'br']);
const linkedHeadings = new Set(['h2', 'h3', 'h4']);
let htmlParser;

function attr(node, name) {
  return node.attrs?.find(attribute => attribute.name === name)?.value || '';
}

function* children(root) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    yield node;
    if (skipped.has(node.tagName)) continue;
    for (let index = (node.childNodes?.length || 0) - 1; index >= 0; index -= 1) stack.push(node.childNodes[index]);
  }
}

function plainText(node, limit) {
  let output = '';
  for (const child of children(node)) {
    if (blocks.has(child.tagName)) output += '\n';
    if (child.nodeName === '#text') output += child.value.replace(/\s+/g, ' ');
    if (output.length > limit) break;
  }
  return output.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function articleLinks(document, base) {
  const links = new Map();
  for (const node of children(document)) {
    const heading = linkedHeadings.has(node.tagName);
    const linkedHeading = node.tagName === 'a' && node.childNodes?.some(child => linkedHeadings.has(child.tagName));
    if (!heading && !linkedHeading) continue;
    const anchor = linkedHeading ? node : [...children(node)].find(child => child.tagName === 'a');
    const href = attr(anchor || {}, 'href');
    const title = plainText(node, 240);
    if (!href || href.startsWith('#') || title.length < 14) continue;
    try {
      const url = publicUrl(new URL(href, base).href);
      if (url !== base && !links.has(url)) links.set(url, { url, title: title.slice(0, 240) });
    } catch {
      // An index can contain mail, download, and navigation links.
    }
    if (links.size >= 16) break;
  }
  return [...links.values()];
}

async function pageText(page, limit) {
  if (!page.mime.includes('html')) {
    const content = page.data.toString('utf8').trim();
    return { url: page.url, title: new URL(page.url).hostname, content: content.slice(0, limit), truncated: content.length > limit };
  }
  htmlParser ||= import('parse5');
  const { parse } = await htmlParser;
  const document = parse(page.data.toString('utf8'), { scriptingEnabled: false });
  let title = '';
  let publishedAt = '';
  let article;
  let main;
  let body;
  for (const node of children(document)) {
    if (node.tagName === 'meta') {
      const key = attr(node, 'property') || attr(node, 'name') || attr(node, 'itemprop');
      if (key === 'og:title') title = attr(node, 'content');
      if (['article:published_time', 'datePublished', 'pubdate', 'date'].includes(key)) {
        publishedAt ||= attr(node, 'content');
      }
    }
    if (node.tagName === 'title') title ||= plainText(node, 240);
    if (node.tagName === 'time' && attr(node, 'itemprop') === 'datePublished') publishedAt ||= attr(node, 'datetime');
    if (!publishedAt && node.tagName === 'script' && attr(node, 'type') === 'application/ld+json') {
      const value = node.childNodes?.[0]?.value;
      if (value && value.length < 64000) {
        try {
          const data = JSON.parse(value);
          const entries = Array.isArray(data) ? data : data['@graph'] || [data];
          publishedAt = entries.find(item => typeof item?.datePublished === 'string')?.datePublished || '';
        } catch {
          // Invalid or unrelated structured metadata is not evidence of a date.
        }
      }
    }
    if (node.tagName === 'article') article ||= node;
    if (node.tagName === 'main') main ||= node;
    if (node.tagName === 'body') body ||= node;
  }
  const content = plainText(article || main || body || document, limit);
  if (!content) throw problem(502, 'The website returned no readable text.');
  const validDate = /^\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+Z?)?$/.test(publishedAt) && Number.isFinite(Date.parse(publishedAt));
  return {
    url: page.url, title: text(title).slice(0, 240) || new URL(page.url).hostname,
    publishedAt: validDate ? publishedAt : undefined,
    content: content.slice(0, limit), truncated: content.length > limit, links: articleLinks(document, page.url)
  };
}

module.exports = { publicUrl, fetchPublic, pageText, isPublic };
