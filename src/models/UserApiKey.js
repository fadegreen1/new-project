'use strict';

const { mongoose } = require('../config/db');

/**
 * A Telegram user's MEXC API credentials, stored ENCRYPTED at rest (never in
 * plaintext). Keyed by chat id, so each user only ever accesses their own.
 * Keys must be view-only; this app is read-only and never trades.
 */
const userApiKeySchema = new mongoose.Schema({
  chatId: { type: String, required: true, unique: true, index: true },
  apiKeyEnc: { type: String, required: true },
  apiSecretEnc: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.models.UserApiKey || mongoose.model('UserApiKey', userApiKeySchema);
