'use strict';

const { mongoose } = require('../config/db');

/**
 * Module 4 — Trade Journal entry.
 *
 * The fields that make this more than a P&L log are the behavioural ones:
 * followedPlan, convictionSource, and emotionalState. The review endpoint
 * breaks win rate down by convictionSource specifically to expose whether
 * "borrowed" or "social" ideas underperform the trader's own.
 */
const journalEntrySchema = new mongoose.Schema(
  {
    date: { type: Date, required: true, default: Date.now },
    symbol: { type: String, required: true, uppercase: true, trim: true },
    side: { type: String, required: true, enum: ['long', 'short'] },
    entry: { type: Number, required: true },
    stop: { type: Number, required: true },
    size: { type: Number, required: true }, // position size (quantity, base units)
    leverage: { type: Number, required: true, min: 1 },
    exit: { type: Number, default: null },
    pnl: { type: Number, default: null }, // realised P&L in quote currency
    setupName: { type: String, trim: true, default: '' },
    plannedRR: { type: Number, default: null }, // planned reward:risk
    followedPlan: { type: Boolean, default: null },
    convictionSource: {
      type: String,
      enum: ['own', 'borrowed', 'social'],
      required: true,
    },
    emotionalState: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.JournalEntry || mongoose.model('JournalEntry', journalEntrySchema);
