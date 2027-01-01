const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const note = new mongoose.Schema({
  digest: { type: String, required: true },
  encrypted: { type: String, required: true }
}, { _id: false });

const person = new mongoose.Schema({
  // A deterministic UUID scoped by the device and the normalized name makes enrollment atomic.
  _id: { type: String, required: true },
  deviceId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  enrollmentId: { type: String, default: randomUUID, immutable: true },
  adminUserId: { type: String, default: null },
  personality: { type: String, maxlength: 50 },
  doorActions: { type: [{ type: String, enum: ['lock', 'unlock'] }], default: [] },
  permissionEpoch: { type: Number, default: 0 },
  samples: { type: String, required: true, select: false },
  memoryEnabled: { type: Boolean, default: true },
  memoryEpoch: { type: Number, default: 0 },
  reminder: { type: String, select: false },
  notes: { type: [note], default: [], select: false }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.model('ReachyPerson', person);
