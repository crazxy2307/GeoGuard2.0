const mongoose = require('mongoose');

const sosAlertSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: [Number],
    },
    message: String,
    clientRequestId: String,
    requestFingerprint: String,
    requesterName: String,
    voiceConsent: { type: Boolean, default: false },
    voiceState: String, voiceProviderId: String,
    locationTimestamp: Date,
    locationAccuracy: { type: Number, min: 0 },
    contacts: { type: [String], select: false },
    expiresAt: Date,
    dispatchState: { type: String, default: 'pending' },
    receipts: [{ providerId: String, status: String }],
    isResolved: { type: Boolean, default: false },
    resolvedAt: Date,
  },
  { timestamps: true }
);

sosAlertSchema.index({ userId: 1, clientRequestId: 1 }, { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } });
sosAlertSchema.index({ dispatchState: 1 });
sosAlertSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('SosAlert', sosAlertSchema);
