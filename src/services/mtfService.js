'use strict';

const { fetchKlines } = require('../lib/mexcClient');
const { computeRegime } = require('../lib/setup');
const { alignmentMatrix, TF_ORDER } = require('../lib/mtf');

// Per-(symbol,timeframe) regime cache so the on-demand matrix isn't 6 fresh
// fetches every time. Short TTL — regimes don't flip minute to minute.
const TTL_MS = 10 * 60 * 1000;
const cache = new Map();

async function regimeOf(symbol, tf) {
  const key = `${symbol}|${tf}`;
  const c = cache.get(key);
  if (c && Date.now() - c.at < TTL_MS) return c.trend;
  const candles = await fetchKlines(symbol, { interval: tf, limit: 200 });
  const r = computeRegime(candles);
  const trend = r === 'uptrend' ? 'up' : r === 'downtrend' ? 'down' : 'range';
  cache.set(key, { trend, at: Date.now() });
  return trend;
}

/**
 * Build the multi-timeframe alignment matrix for a symbol against a direction.
 * Best-effort per timeframe.
 */
async function getMatrix(symbol, direction) {
  const rows = [];
  for (const tf of TF_ORDER) {
    try { rows.push({ tf, trend: await regimeOf(symbol, tf) }); }
    catch { rows.push({ tf, trend: null }); }
  }
  const matrix = alignmentMatrix(rows.filter((r) => r.trend), direction);
  matrix.rows = rows; // keep all rows (including unavailable) for display
  return matrix;
}

module.exports = { getMatrix };
