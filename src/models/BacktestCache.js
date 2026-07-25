'use strict';

const { mongoose } = require('../config/db');

/**
 * Cached backtest summary per symbol+interval, so alert-gating doesn't re-run a
 * full backtest on every scan. Refreshed on a TTL (edge changes slowly).
 */
const backtestCacheSchema = new mongoose.Schema({
  symbol: { type: String, required: true, uppercase: true },
  interval: { type: String, required: true },
  summary: { type: mongoose.Schema.Types.Mixed, required: true },
  computedAt: { type: Date, required: true },
});
backtestCacheSchema.index({ symbol: 1, interval: 1 }, { unique: true });

module.exports = mongoose.models.BacktestCache || mongoose.model('BacktestCache', backtestCacheSchema);
