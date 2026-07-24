'use strict';

const { fetchKlines, fetchFundingRate, fetchTicker } = require('../lib/mexcClient');
const { analyzeSetup } = require('../lib/setup');
const { positioningAdjust } = require('../lib/positioning');
const oiService = require('./oiService');

const DEFAULT_WATCHLIST = ['BTC_USDT', 'ETH_USDT', 'SOL_USDT', 'XRP_USDT', 'DOGE_USDT'];

/**
 * Scan a single symbol: candles -> scored setup, then adjusted by derivatives
 * positioning (funding rate + open interest). Read-only. Positioning fetches
 * are best-effort and never fail the scan.
 * @returns {Promise<object>} result with score, direction, signals, positioning
 */
async function scanSymbol(symbol, { interval = 'Min15', enabled } = {}) {
  const candles = await fetchKlines(symbol, { interval, limit: 200 });
  const analysis = analyzeSetup(candles, enabled ? { enabled } : undefined);

  const [funding, ticker] = await Promise.all([
    fetchFundingRate(candles.symbol).catch(() => null),
    fetchTicker(candles.symbol).catch(() => null),
  ]);
  const fundingRate = funding ? funding.fundingRate : null;
  const pos = positioningAdjust({ fundingRate, direction: analysis.direction });
  const openInterest = ticker ? ticker.openInterest : null;
  const oiChangePct = await oiService.recordAndDelta(candles.symbol, openInterest).catch(() => null);

  const score = Math.max(0, Math.min(100, Math.round(analysis.score + pos.adjust)));
  const reasons = analysis.reasons.slice();
  if (pos.note) reasons.push('Positioning: ' + pos.note);

  const positioning = {
    fundingRate,
    fundingState: pos.funding.state,
    fundingLevel: pos.funding.level,
    note: pos.note,
    squeezeRisk: pos.squeezeRisk,
    scoreAdjust: pos.adjust,
    openInterest,
    oiChangePct,
  };

  return { symbol: candles.symbol, interval, ...analysis, score, positioning, reasons };
}

/**
 * Scan a watchlist. Each symbol is independent — one failure never sinks the
 * batch; failed symbols are reported with their error.
 * @returns {Promise<{scannedAt:string, interval:string, results:object[], errors:object[]}>}
 */
async function scanWatchlist(symbols, opts = {}) {
  const list = (Array.isArray(symbols) && symbols.length ? symbols : DEFAULT_WATCHLIST)
    .map((s) => String(s).trim().toUpperCase())
    .filter(Boolean);

  const settled = await Promise.allSettled(list.map((s) => scanSymbol(s, opts)));
  const results = [];
  const errors = [];
  settled.forEach((r, idx) => {
    if (r.status === 'fulfilled') results.push(r.value);
    else errors.push({ symbol: list[idx], error: r.reason && r.reason.message });
  });

  // Highest-scoring setups first, so the best opportunities surface at the top.
  results.sort((a, b) => b.score - a.score);
  return { scannedAt: new Date().toISOString(), interval: opts.interval || 'Min15', results, errors };
}

module.exports = { scanSymbol, scanWatchlist, DEFAULT_WATCHLIST };
