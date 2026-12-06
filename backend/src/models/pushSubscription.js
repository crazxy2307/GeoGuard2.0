const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  endpoint: { type: String, unique: true, required: true }, keys: { p256dh: String, auth: String },
  region: { lat: Number, lng: Number }, regions: [{ lat: Number, lng: Number }], radius: Number, minSeverity: Number, categories: [String],
  expiresAt: Date,
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('PushSubscription', schema);
