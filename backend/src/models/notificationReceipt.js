const mongoose = require('mongoose');
const schema = new mongoose.Schema({ channel: String, recipientId: String, incidentId: String, status: String, expiresAt: Date }, { timestamps: true });
schema.index({ channel: 1, recipientId: 1, incidentId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('NotificationReceipt', schema);
