'use strict';

const { atr, sma, priorExtremes } = require('./indicators');

/**
 * Estimate the probability that the latest directional move is a FAKE breakout,
 * from candle structure. Pure. High probability => reduce confidence / avoid.
 *
 * Signals of a fakeout on the decision bar:
 *   - a large wick against the move (rejection)
 *   - a small body relative to range (indecision)
 *   - below-average volume on the "breakout"
 *   - no volatility (ATR) expansion
 *   - close back inside the prior range (failed to hold)
 *
 * @returns {{probability:number, reasons:string[]}} probability in [0,1]
 */
function fakeoutProbability(candles, { direction } = {}) {
  const { open, high, low, close, volume = [] } = candles;
  const n = Array.isArray(close) ? close.length : 0;
  if (n < 25 || (direction !== 'bullish' && direction !== 'bearish')) {
    return { probability: 0.5, reasons: ['not enough context to judge'] };
  }
  const i = n - 1;
  const reasons = [];
  let p = 0.15; // base: assume mostly genuine until flags accumulate

  const range = high[i] - low[i];
  const body = Math.abs(close[i] - open[i]);
  const upperWick = high[i] - Math.max(close[i], open[i]);
  const lowerWick = Math.min(close[i], open[i]) - low[i];

  if (range > 0) {
    if (direction === 'bullish' && upperWick / range > 0.5) { p += 0.25; reasons.push('large upper wick — sellers rejected the highs'); }
    if (direction === 'bearish' && lowerWick / range > 0.5) { p += 0.25; reasons.push('large lower wick — buyers rejected the lows'); }
    if (body / range < 0.35) { p += 0.12; reasons.push('small candle body — indecision'); }
  }

  const vAvg = sma(volume, 20)[i];
  if (vAvg && volume[i] != null && volume[i] < vAvg) { p += 0.2; reasons.push('below-average volume on the move'); }

  const atrArr = atr(high, low, close, 14);
  if (atrArr[i] != null && atrArr[i - 1] != null && atrArr[i] <= atrArr[i - 1]) { p += 0.1; reasons.push('no volatility expansion behind the move'); }

  const { priorHigh, priorLow } = priorExtremes(high, low, 20);
  if (direction === 'bullish' && priorHigh[i] != null && close[i] < priorHigh[i]) { p += 0.2; reasons.push('closed back below the breakout level'); }
  if (direction === 'bearish' && priorLow[i] != null && close[i] > priorLow[i]) { p += 0.2; reasons.push('closed back above the breakdown level'); }

  p = Math.max(0, Math.min(1, p));
  if (!reasons.length) reasons.push('clean move — no fakeout flags');
  return { probability: Math.round(p * 100) / 100, reasons };
}

module.exports = { fakeoutProbability };
