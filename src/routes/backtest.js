'use strict';

const express = require('express');
const router = express.Router();
const { runBacktest } = require('../services/backtestService');
const { toApiSymbol } = require('../lib/symbol');

const ALLOWED_INTERVALS = ['Min15', 'Min30', 'Min60', 'Hour4', 'Day1'];

/**
 * GET /api/backtest?symbol=BTC_USDT&interval=Hour1&rr=1.5&minScore=45
 * Walk-forward backtest of the technical setup score. Read-only.
 */
router.get('/', async (req, res) => {
  const symbol = toApiSymbol(req.query.symbol || '');
  if (!symbol) return res.status(400).json({ ok: false, error: 'symbol is required' });
  const interval = ALLOWED_INTERVALS.includes(req.query.interval) ? req.query.interval : 'Min60';

  const rr = clampNum(req.query.rr, 1.5, 0.5, 5);
  const maxHold = clampNum(req.query.maxHold, 24, 4, 200);
  const minScore = clampNum(req.query.minScore, 0, 0, 100);
  const feeR = clampNum(req.query.feeR, 0.05, 0, 1); // default ~0.05R cost per trade

  try {
    const out = await runBacktest(symbol, { interval, rr, maxHold, minScore, feeR });
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

function clampNum(v, dflt, lo, hi) {
  if (v == null || v === '') return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(lo, Math.min(hi, n));
}

module.exports = router;
