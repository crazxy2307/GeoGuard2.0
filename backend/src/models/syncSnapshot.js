const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  _id: String, region: { type: String, required: true },
  records: [mongoose.Schema.Types.Mixed], changes: [mongoose.Schema.Types.Mixed],
  reset: Boolean, revision: Number, expiresAt: { type: Date, required: true },
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('SyncSnapshot', schema);
