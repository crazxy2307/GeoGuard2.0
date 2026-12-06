const mongoose = require('mongoose');
const schema = new mongoose.Schema({ tokenHash: { type: String, unique: true }, userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true }, expiresAt: Date }, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('ReportSyncGrant', schema);
