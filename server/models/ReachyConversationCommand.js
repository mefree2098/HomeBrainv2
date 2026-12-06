const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  requestId: { type: String, required: true },
  fingerprint: { type: String, required: true },
  state: { type: String, enum: ['running', 'completed', 'failed'], required: true },
  message: { type: String, required: true },
  heartbeatAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true }
}, { versionKey: false });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('ReachyConversationCommand', schema);
