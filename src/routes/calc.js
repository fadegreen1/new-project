'use strict';

const express = require('express');
const router = express.Router();
const { evaluate } = require('../services/riskService');
const { fetchContractDetail, fetchTicker, buildTierTable, selectMmr } = require('../lib/mexcClient');
const { toApiSymbol } = require('../lib/symbol');

/**
 * GET /api/price?symbol=BTC_USDT — live market price for a symbol (public,
 * no auth). Returns last price and mark (fair) price.
 */
router.get('/price', async (req, res) => {
  const symbol = toApiSymbol(req.query.symbol || '');
  if (!symbol) return res.status(400).json({ ok: false, error: 'symbol is required' });
  try {
    const t = await fetchTicker(symbol);
    res.json({ ok: true, symbol: t.symbol, lastPrice: t.lastPrice, markPrice: t.markPrice, indexPrice: t.indexPrice });
  } catch (err) {
    res.status(502).json({ ok: false, symbol, error: err.message });
  }
});

/**
 * GET /api/mexc-check?symbol=BTC_USDT — browser-viewable diagnostic.
 * Confirms the live MEXC fetch works and the tier ladder reconstructs, so the
 * parser can be verified from a phone with no terminal. Read-only.
 */
router.get('/mexc-check', async (req, res) => {
  const symbol = toApiSymbol(req.query.symbol || 'BTC_USDT');
  try {
    const detail = await fetchContractDetail(symbol);
    const rawFields = {};
    for (const f of [
      'symbol', 'maintenanceMarginRate', 'contractSize',
      'riskBaseVol', 'riskIncrVol', 'riskIncrMmr', 'riskIncrImr', 'riskLevelLimit',
    ]) {
      rawFields[f] = detail[f];
    }
    const table = buildTierTable(detail);
    const price = Number(detail.fairPrice || detail.lastPrice || detail.indexPrice) || 60000;
    const sample = selectMmr(table, 3000, price);
    res.json({
      ok: true,
      symbol,
      rawFields,
      note: 'If any rawFields value is null/undefined, MEXC renamed a field — send this JSON back for a one-line parser fix.',
      tiered: table.tiered,
      contractSize: table.contractSize,
      tiers: table.tiers.map((t) => ({ level: t.level, maxVol: t.maxVol === Infinity ? null : t.maxVol, mmr: t.mmr })),
      sampleSelection: { atPrice: price, notional: 3000, tier: sample.level, mmr: sample.mmr },
    });
  } catch (err) {
    res.status(err.code === 'MEXC_UNAVAILABLE' ? 502 : 400).json({
      ok: false,
      symbol,
      error: err.message,
      hint: 'On a normal internet connection this endpoint is public. A failure here usually means the host network blocks contract.mexc.com.',
    });
  }
});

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
    symbol: toApiSymbol(b.symbol),
    marginMode: String(b.marginMode || 'isolated').toLowerCase(),
    mmrOverride: b.mmrOverride === '' || b.mmrOverride == null ? null : Number(b.mmrOverride),
  };
}

module.exports = router;
