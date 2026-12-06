const mongoose = require('mongoose');
const attempt = new mongoose.Schema({ _id: String, bindingHash: String, returnOrigin: String, expiresAt: Date });
attempt.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const ticket = new mongoose.Schema({ _id: String, bindingHash: String, returnOrigin: String, userId: mongoose.Schema.Types.ObjectId, expiresAt: Date });
ticket.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = { OAuthAttempt: mongoose.model('OAuthAttempt', attempt), OAuthTicket: mongoose.model('OAuthTicket', ticket) };
