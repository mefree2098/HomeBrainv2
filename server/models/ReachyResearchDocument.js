const mongoose = require('mongoose');

const sectionSchema = new mongoose.Schema({
  name: { type: String, required: true },
  text: { type: String, required: true },
  vector: { type: [Number], required: true }
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  deviceId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  address: { type: String, required: true },
  embeddingModel: { type: String, required: true },
  sections: { type: [sectionSchema], required: true }
}, { timestamps: true });

module.exports = mongoose.model('ReachyResearchDocument', schema);
