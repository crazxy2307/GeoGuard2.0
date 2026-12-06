const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  clientJourneyId: { type: String, required: true }, destination: String,
  contacts: { type: [String], select: false }, state: { type: String, default: 'active', index: true },
  dueAt: Date, graceMs: { type: Number, default: 300000 },
  lastLocation: { lat: Number, lng: Number, accuracy: Number, timestamp: Date },
  receipts: [{ providerId: String, status: String }],
  expiresAt: { type: Date, default: () => new Date(Date.now() + 7 * 86400000) },
}, { timestamps: true });
schema.index({ userId: 1, clientJourneyId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('Journey', schema);
