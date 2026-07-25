'use strict';

const { fetchKlines } = require('../lib/mexcClient');
const { returnsCorrelation } = require('../lib/correlation');
const { toApiSymbol } = require('../lib/symbol');

const BASES = ['BTC_USDT', 'ETH_USDT', 'SOL_USDT'];

/**
 * Correlation of a symbol's returns with BTC / ETH / SOL over recent candles.
 * Read-only. Skips comparing a base coin with itself.
 */
async function getCorrelations(symbol, interval = 'Min60') {
  const sym = toApiSymbol(symbol);
  const target = await fetchKlines(sym, { interval, limit: 200 });
  const out = [];
  for (const base of BASES) {
    if (base === sym) continue;
    try {
      const b = await fetchKlines(base, { interval, limit: 200 });
      out.push({ asset: base.replace('_USDT', ''), corr: returnsCorrelation(target.close, b.close) });
    } catch {
      out.push({ asset: base.replace('_USDT', ''), corr: null });
    }
  }
  return { symbol: sym, interval, correlations: out };
}

module.exports = { getCorrelations };
