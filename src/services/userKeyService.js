'use strict';

const cryptoLib = require('../lib/crypto');
const { isDbReady } = require('../config/db');
const UserApiKey = require('../models/UserApiKey');

// Whole feature is off unless the owner opts in AND an encryption key is set.
const ENABLED = process.env.USER_KEYS_ENABLED === 'true';

function isEnabled() {
  return ENABLED && cryptoLib.isConfigured();
}

/** Why the feature can't run right now, or null if it can. */
function unavailableReason() {
  if (!ENABLED) return 'Account connection is turned off on this bot.';
  if (!cryptoLib.isConfigured()) return 'The bot is missing its encryption key, so keys cannot be stored safely.';
  if (!isDbReady()) return 'The database is unavailable, so keys cannot be stored right now.';
  return null;
}

/** Store a user's (encrypted) MEXC credentials. */
async function connect(chatId, apiKey, apiSecret) {
  const reason = unavailableReason();
  if (reason) throw new Error(reason);
  if (!apiKey || !apiSecret) throw new Error('Both an API key and secret are required.');
  await UserApiKey.findOneAndUpdate(
    { chatId: String(chatId) },
    { apiKeyEnc: cryptoLib.encrypt(apiKey), apiSecretEnc: cryptoLib.encrypt(apiSecret), createdAt: new Date() },
    { upsert: true }
  );
}

/** Retrieve a user's decrypted credentials, or null if none / unavailable. */
async function get(chatId) {
  if (!isEnabled() || !isDbReady()) return null;
  const doc = await UserApiKey.findOne({ chatId: String(chatId) }).lean();
  if (!doc) return null;
  try {
    return { key: cryptoLib.decrypt(doc.apiKeyEnc), secret: cryptoLib.decrypt(doc.apiSecretEnc) };
  } catch {
    return null; // key rotated / corrupt — treat as not connected
  }
}

async function disconnect(chatId) {
  if (!isDbReady()) return false;
  const r = await UserApiKey.findOneAndDelete({ chatId: String(chatId) });
  return Boolean(r);
}

module.exports = { isEnabled, unavailableReason, connect, get, disconnect };
