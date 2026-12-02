// zigbee-herdsman adds BigInt.prototype.toJSON, so JSON.stringify normally
// hands Matter a decimal string before its typed-storage replacer can run.
// A per-value toJSON returns the primitive directly to that replacer. Matter
// retains its own on-disk encoding, including precision for 64-bit node IDs.
function protectBigInts(value) {
  if (typeof value === 'bigint') return { toJSON: () => value };
  if (Array.isArray(value)) return value.map(protectBigInts);
  if (value instanceof Map) {
    return new Map([...value].map(([key, entry]) => [protectBigInts(key), protectBigInts(entry)]));
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === null || proto === Object.prototype) {
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, protectBigInts(entry)]));
    }
  }
  return value;
}

function restoreId(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) return value;
  const id = BigInt(value);
  return id <= 0xffffffffffffffffn ? id : value;
}

// Older controllers saved these unsigned 64-bit fields as decimal text.
// Repair the decoded record in memory so the existing fabric and identity
// can reopen. All other strings, including labels and keys, stay opaque.
function restoreControllerIds(contexts, key, record) {
  const path = [...contexts, key].join('.');
  switch (path) {
    case 'certificates.rootCertId':
    case 'certificates.nextCertificateId':
    case 'events.lastEventNumber':
      return restoreId(record);
    case 'fabrics.fabrics':
    case 'root.operationalCredentials.fabrics': {
      if (!Array.isArray(record)) break;
      const fields = path === 'fabrics.fabrics'
        ? ['fabricId', 'nodeId', 'rootNodeId', 'globalId']
        : ['fabricId', 'nodeId'];
      for (const fabric of record) {
        if (!fabric || typeof fabric !== 'object') continue;
        for (const field of fields) {
          if (Object.hasOwn(fabric, field)) fabric[field] = restoreId(fabric[field]);
        }
      }
      break;
    }
    case 'root.accessControl.acl':
      if (Array.isArray(record)) {
        for (const entry of record) {
          if (Array.isArray(entry?.subjects)) entry.subjects = entry.subjects.map(restoreId);
        }
      }
      break;
  }
  return record;
}

function createMatterEnvironment() {
  const { FileStorageDriver, NodeJsEnvironment } = require('@matter/nodejs');
  const { StorageService } = require('@matter/main');
  const environment = NodeJsEnvironment();
  environment.get(StorageService).registerDriver({
    id: FileStorageDriver.id,
    async create(namespace, descriptor) {
      const driver = await FileStorageDriver.create(namespace, descriptor);
      const get = driver.get.bind(driver);
      driver.get = async (contexts, key) => restoreControllerIds(contexts, key, await get(contexts, key));
      const set = driver.set.bind(driver);
      driver.set = (contexts, keyOrValues, value) => {
        if (typeof BigInt.prototype.toJSON !== 'function') return set(contexts, keyOrValues, value);
        return typeof keyOrValues === 'string'
          ? set(contexts, keyOrValues, protectBigInts(value))
          : set(contexts, protectBigInts(keyOrValues));
      };
      return driver;
    }
  });
  return environment;
}

module.exports = { createMatterEnvironment };
