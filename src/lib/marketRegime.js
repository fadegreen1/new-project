'use strict';

const { ema, atr, percentileRankOfLast } = require('./indicators');

/**
 * Classify the market regime from candles: trend direction + volatility state,
 * with a strategy hint. Pure. Regimes: Trending Bullish/Bearish, Range, each
 * optionally High/Low volatility. (Accumulation/Distribution/Transition are
 * intentionally folded into Range for now — reliably detecting them needs more
 * than price and would be guesswork; flagged for a later phase.)
 *
 * @returns {{trend:'up'|'down'|'range', volatility:'high'|'normal'|'low',
 *            label:string, strategyHint:string, atrPct:number|null}}
 */
function classifyRegime(candles) {
  const { high, low, close } = candles;
  const n = Array.isArray(close) ? close.length : 0;
  if (n < 55) return { trend: 'range', volatility: 'normal', label: 'Range', strategyHint: 'mean reversion', atrPct: null };
  const i = n - 1;

  const e50 = ema(close, 50);
  const slope = e50[i] - e50[Math.max(0, i - 5)];
  let trend = 'range';
  if (close[i] > e50[i] && slope > 0) trend = 'up';
  else if (close[i] < e50[i] && slope < 0) trend = 'down';

  const atrArr = atr(high, low, close, 14);
  const atrPctArr = atrArr.map((a, idx) => (a != null && close[idx] ? a / close[idx] : null));
  const pr = percentileRankOfLast(atrPctArr.slice(0, i + 1), 50);
  const volatility = pr == null ? 'normal' : pr >= 0.8 ? 'high' : pr <= 0.2 ? 'low' : 'normal';

  let label;
  let strategyHint;
  if (trend === 'up') { label = 'Trending Bullish'; strategyHint = 'buy pullbacks toward the trend'; }
  else if (trend === 'down') { label = 'Trending Bearish'; strategyHint = 'sell rallies with the trend'; }
  else { label = 'Range'; strategyHint = 'fade the edges / mean-revert'; }
  if (volatility === 'high') { label += ' · High volatility'; strategyHint += ' (use wider ATR stops)'; }
  else if (volatility === 'low') { label += ' · Low volatility'; strategyHint += ' (smaller targets, expect a squeeze)'; }

  return { trend, volatility, label, strategyHint, atrPct: atrPctArr[i] };
}

module.exports = { classifyRegime };
