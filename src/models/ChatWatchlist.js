'use strict';

const { mongoose } = require('../config/db');

/**
 * Per-chat watchlist so each Telegram user curates their own symbols. Keyed by
 * the chat id (a string), independent of any other user.
 */
const chatWatchlistSchema = new mongoose.Schema({
  chatId: { type: String, required: true, unique: true, index: true },
  symbols: { type: [String], default: [] },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.models.ChatWatchlist || mongoose.model('ChatWatchlist', chatWatchlistSchema);
