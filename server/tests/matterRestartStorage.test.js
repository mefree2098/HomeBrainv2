const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { NodeJsEnvironment } = require('@matter/nodejs');
const { StorageService } = require('@matter/main');
const { createMatterEnvironment } = require('../services/matterFileStorage');

test('Matter reopens legacy controller identity and preserves typed storage alongside Zigbee', async (t) => {
  require('zigbee-herdsman');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'matter-zigbee-storage-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  async function open(createEnvironment) {
    const env = createEnvironment();
    env.vars.set('storage.path', directory);
    return env.get(StorageService).open('controller');
  }
  const id = 0xfffffffffffffffen;
  const legacy = await open(NodeJsEnvironment);
  await legacy.createContext('certificates').set('rootCertId', id);
  await legacy.createContext('fabrics').set('fabrics', [{ nodeId: id, fabricId: 1n, label: '1234' }]);
  await legacy.createContext('root').createContext('accessControl').set('acl', [{ subjects: [id] }]);
  await legacy.close();

  const fixed = await open(createMatterEnvironment);
  assert.equal(await fixed.createContext('certificates').get('rootCertId'), id);
  assert.deepEqual(await fixed.createContext('fabrics').get('fabrics'), [{ nodeId: id, fabricId: 1n, label: '1234' }]);
  assert.deepEqual(await fixed.createContext('root').createContext('accessControl').get('acl'), [{ subjects: [id] }]);
  const mixed = { ids: [id, '1234'], table: new Map([[id, 2n]]), bytes: Uint8Array.of(1, 2) };
  await fixed.createContext('new').set({ mixed, single: id });
  await fixed.createContext('new').set('other', 3n);
  await fixed.close();

  const reopened = await open(NodeJsEnvironment);
  assert.deepEqual(await reopened.createContext('new').get('mixed'), mixed);
  assert.equal(await reopened.createContext('new').get('single'), id);
  assert.equal(await reopened.createContext('new').get('other'), 3n);
  await reopened.close();
  assert.equal(JSON.stringify(id), '"18446744073709551614"');
});
