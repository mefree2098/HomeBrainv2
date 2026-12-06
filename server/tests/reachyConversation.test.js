const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');
const localModel = require('../services/reachyLocalModelService');
const conversation = require('../services/reachyConversationService');
const credentials = require('../services/workflowCredentialService');

test('local model destinations accept private addresses and reject external and metadata addresses', () => {
  assert.equal(localModel.normalizeAddress('192.168.2.81'), 'http://192.168.2.81:11434');
  assert.equal(localModel.normalizeAddress('fd00::1'), 'http://[fd00::1]:11434');
  assert.equal(localModel.normalizeAddress('127.0.0.1:1234'), 'http://127.0.0.1:1234');
  assert.equal(localModel.normalizeAddress('192.168.2.81:80'), 'http://192.168.2.81:80');
  for (const address of ['8.8.8.8', '169.254.169.254', 'http://[::ffff:169.254.169.254]',
    'http://user@127.0.0.1', '192.168.0.1/api/tags', 'https://example.test']) {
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
  assert.deepEqual(calls.map(call => call.path), ['/api/tags', '/v1/models', '/v1/chat/completions']);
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
  assert.deepEqual(new Set(targets.map(target => target.id)), new Set(['light', 'desk', 'desk-flow']));
  assert.equal(conversation.matchingTargets(targets, { kind: 'device', onOnly: true })[0].name, 'Desk Light');
  assert.equal(conversation.matchingTargets(targets, { kind: 'device', name: 'desk', room: 'Office' }).length, 0);
});
