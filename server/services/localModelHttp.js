const axios = require('axios');
const dns = require('node:dns');
const http = require('node:http');
const https = require('node:https');
const { BlockList, isIP } = require('node:net');

const lan = new BlockList();
for (const [subnet, prefix] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8]]) {
  lan.addSubnet(subnet, prefix, 'ipv4');
}
lan.addSubnet('fc00::', 7, 'ipv6');
lan.addAddress('::1', 'ipv6');

const problem = (status, message) => Object.assign(new Error(message), { status });
const text = value => typeof value === 'string' ? value.trim() : '';
const isLan = (address, family) => [4, 6].includes(family) && lan.check(address, 'ipv' + family);

function normalizeAddress(value) {
  const raw = text(value);
  let url;
  try {
    if (!raw || raw.length > 240 || /[\s\\?#%]/.test(raw) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(raw)) throw new Error();
    url = new URL(raw.includes('://') ? raw : 'http://' + (isIP(raw) === 6 ? '[' + raw + ']' : raw));
  } catch {
    throw problem(400, 'Enter a local hostname or IP address with an optional port and base path.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || (family ? !isLan(host, family) : !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(host))
    || !/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/i.test(url.pathname)) {
    throw problem(400, 'Use a private LAN or loopback address for the model server.');
  }
  const authority = raw.replace(/^https?:\/\//i, '').split('/')[0];
  const explicitPort = isIP(authority) === 6 ? '' : authority.match(/:(\d+)$/)?.[1];
  const port = url.port || explicitPort || (url.protocol === 'http:' ? '11434' : '');
  if (port && Number(port) < 1) throw problem(400, 'Enter a valid model server port.');
  return url.protocol + '//' + url.hostname + (port ? ':' + Number(port) : '') + url.pathname.replace(/\/$/, '');
}

function localLookup(host, options, callback) {
  dns.lookup(host, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some(record => !isLan(record.address, record.family))) {
      return callback(problem(400, 'The model server hostname must resolve to private LAN or loopback addresses.'));
    }
    const supported = options.family ? addresses.filter(record => record.family === options.family) : addresses;
    if (!supported.length) return callback(problem(400, 'The model server did not resolve to a compatible address.'));
    if (options.all) return callback(null, supported);
    return callback(null, supported[0].address, supported[0].family);
  });
}

const agents = {
  httpAgent: new http.Agent({ keepAlive: true, lookup: localLookup, maxSockets: 8, maxFreeSockets: 4 }),
  httpsAgent: new https.Agent({ keepAlive: true, lookup: localLookup, maxSockets: 8, maxFreeSockets: 4 })
};

function request(address, path, pin, options = {}) {
  if (!/^\/[a-zA-Z0-9_./%-]+$/.test(path) || path.startsWith('//') || /(?:^|\/)\.{1,2}(?:\/|$)/.test(path)) {
    throw problem(400, 'Invalid local model API path.');
  }
  const { data, timeout = 3500, signal, responseType = 'json', maxContentLength = 2 * 1024 * 1024 } = options;
  return axios.request({
    ...agents,
    baseURL: normalizeAddress(address),
    url: path,
    allowAbsoluteUrls: false,
    method: data === undefined ? 'GET' : 'POST',
    data,
    headers: pin ? { Authorization: 'Bearer ' + pin } : {},
    timeout,
    signal,
    responseType,
    proxy: false,
    maxRedirects: 0,
    maxBodyLength: 24 * 1024 * 1024,
    maxContentLength
  });
}

module.exports = { normalizeAddress, request, problem, text };
