const { createHash } = require('node:crypto');
const Document = require('../models/ReachyResearchDocument');
const { chooseModel, documentText, indexDocuments, parseFile, retrieve } = require('./omlxFiles');
const { problem } = require('./localModelHttp');

const pending = new Map();
const limit = 8;

function metadata(record) {
  return {
    id: record._id, name: record.name, embeddingModel: record.embeddingModel,
    sections: record.sections.length, updatedAt: record.updatedAt
  };
}

async function list(deviceId) {
  const records = await Document.find({ deviceId }).select('name embeddingModel updatedAt sections.name').sort({ createdAt: -1 }).limit(limit).lean();
  return records.map(metadata);
}

async function add(deviceId, connection, input, signal) {
  const file = parseFile(input);
  const id = createHash('sha256').update(deviceId).update('\0').update(file.name).update('\0').update(file.data).digest('hex');
  const previous = pending.get(deviceId) || Promise.resolve();
  const operation = previous.catch(() => {}).then(async () => {
    signal?.throwIfAborted();
    const embedding = chooseModel(connection, 'embedding');
    const existing = await Document.findById(id).lean();
    if (existing?.embeddingModel === embedding.id && existing.address === connection.provider.address) return metadata(existing);
    if (!existing && await Document.countDocuments({ deviceId }) >= limit) throw problem(413, 'The Reachy document library holds up to eight files.');
    const extracted = await documentText(connection, file, signal);
    const indexed = await indexDocuments(connection, [extracted], signal);
    signal?.throwIfAborted();
    const record = await Document.findOneAndUpdate({ _id: id, deviceId }, {
      $set: {
        deviceId, name: file.name, address: connection.provider.address,
        embeddingModel: indexed.model, sections: indexed.sections
      }
    }, { upsert: true, returnDocument: 'after' });
    return metadata(record);
  });
  pending.set(deviceId, operation);
  try {
    return await operation;
  } finally {
    if (pending.get(deviceId) === operation) pending.delete(deviceId);
  }
}

async function remove(deviceId, id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw problem(404, 'Reachy document not found.');
  const result = await Document.deleteOne({ _id: id, deviceId });
  if (!result.deletedCount) throw problem(404, 'Reachy document not found.');
}

async function find(deviceId, connection, question, signal) {
  const embedding = chooseModel(connection, 'embedding');
  const records = await Document.find({ deviceId, address: connection.provider.address, embeddingModel: embedding.id }).limit(limit).lean();
  if (!records.length) throw problem(409, 'Index a document using the selected oMLX embedding model first.');
  return retrieve(connection, question, records.flatMap(record => record.sections), signal);
}

module.exports = { list, add, remove, find };
