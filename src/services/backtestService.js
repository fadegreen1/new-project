'use strict';

const { fetchKlines } = require('../lib/mexcClient');
const { backtest } = require('../lib/backtest');

/**
 * Fetch as much history as MEXC returns for the interval and run the
 * walk-forward backtest. Read-only.
 */
async function runBacktest(symbol, { interval = 'Hour1', rr, maxHold, minScore, feeR } = {}) {
  const candles = await fetchKlines(symbol, { interval });
  const result = backtest(candles, { rr, maxHold, minScore, feeR });
  return { symbol: candles.symbol, interval, bars: candles.close.length, ...result };
}

module.exports = { runBacktest };
