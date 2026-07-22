'use strict';

const express = require('express');
const router = express.Router();
const { evaluate } = require('../services/riskService');

/**
 * POST /api/calc — run modules 1-3 for one set of inputs.
 * Read-only. Returns sizer + liquidation + safety, including degrade states.
 */
router.post('/calc', async (req, res) => {
  const input = coerceInput(req.body || {});
  try {
    const result = await evaluate(input);
    res.json({ ok: true, result });
  } catch (err) {
    if (err.code === 'VALIDATION') {
      return res.status(400).json({ ok: false, error: err.message, details: err.details || null });
    }
    console.error('[calc] unexpected error:', err);
    res.status(500).json({ ok: false, error: 'Internal error while evaluating risk.' });
  }
});

function coerceInput(b) {
  const num = (v) => (v === '' || v == null ? undefined : Number(v));
  return {
    balance: num(b.balance),
    riskPct: b.riskPct === '' || b.riskPct == null ? 1 : Number(b.riskPct),
    entry: num(b.entry),
    stop: num(b.stop),
    leverage: num(b.leverage),
    side: String(b.side || 'long').toLowerCase(),
    symbol: b.symbol,
    marginMode: String(b.marginMode || 'isolated').toLowerCase(),
    mmrOverride: b.mmrOverride === '' || b.mmrOverride == null ? null : Number(b.mmrOverride),
  };
}

module.exports = router;
