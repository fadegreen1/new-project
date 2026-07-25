'use strict';

const express = require('express');
const router = express.Router();
const { scanWatchlist, DEFAULT_WATCHLIST } = require('../services/scanService');
const { toApiSymbol } = require('../lib/symbol');

const ALLOWED_INTERVALS = ['Min5', 'Min15', 'Min30', 'Min60', 'Hour4', 'Day1'];

/**
 * GET /api/scan?symbols=BTC_USDT,ETH_USDT&interval=Min15
 * Scans a watchlist for setups (read-only). Returns per-symbol signals.
 */
router.get('/', async (req, res) => {
  const symbols = parseSymbols(req.query.symbols);
  const interval = ALLOWED_INTERVALS.includes(req.query.interval) ? req.query.interval : 'Min15';
  try {
    const out = await scanWatchlist(symbols, { interval });
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

function parseSymbols(raw) {
  if (!raw) return DEFAULT_WATCHLIST;
  const list = String(raw)
    .split(',')
    .map((s) => toApiSymbol(s))
    .filter(Boolean)
    .slice(0, 20); // guard: cap the batch size
  return list.length ? list : DEFAULT_WATCHLIST;
}

module.exports = router;
