'use strict';

const { fetchKlines } = require('../lib/mexcClient');
const { detectSignals } = require('../lib/signals');

const DEFAULT_WATCHLIST = ['BTC_USDT', 'ETH_USDT', 'SOL_USDT', 'XRP_USDT', 'DOGE_USDT'];

/**
 * Scan a single symbol: fetch candles and detect setups. Read-only.
 * @returns {Promise<object>} result with symbol, signals, snapshot, lastPrice
 */
async function scanSymbol(symbol, { interval = 'Min15', enabled } = {}) {
  const candles = await fetchKlines(symbol, { interval, limit: 200 });
  const result = detectSignals(candles, enabled ? { enabled } : undefined);
  const lastPrice = candles.close[candles.close.length - 1];
  return { symbol: candles.symbol, interval, lastPrice, ...result };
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

  // Symbols with the most signals first, so what matters surfaces at the top.
  results.sort((a, b) => b.count - a.count);
  return { scannedAt: new Date().toISOString(), interval: opts.interval || 'Min15', results, errors };
}

module.exports = { scanSymbol, scanWatchlist, DEFAULT_WATCHLIST };
