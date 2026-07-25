'use strict';

/**
 * Trade-plan helpers: a smart entry zone, layered take-profits, and a signal
 * expiry estimate. All ATR-based and pure. These are guidance, not guarantees.
 */

const INTERVAL_MIN = { Min1: 1, Min5: 5, Min15: 15, Min30: 30, Min60: 60, Hour4: 240, Hour8: 480, Day1: 1440, Week1: 10080 };

/**
 * Entry zone around the current price, scaled by ATR:
 *   ideal        — a slight pullback into the move
 *   acceptable   — the band still worth entering
 *   late         — chasing; worse risk
 *   avoidBeyond  — do not enter past here (stop too far / R ruined)
 */
function entryZone(price, atrVal, direction) {
  if (!(price > 0) || !(atrVal > 0) || (direction !== 'bullish' && direction !== 'bearish')) return null;
  const dir = direction === 'bullish' ? 1 : -1;
  const a = (m) => roundLike(price - dir * m * atrVal, price);
  const near = a(0.5);
  const far = a(-0.1);
  return {
    ideal: a(0.25),
    acceptableLow: Math.min(near, far),
    acceptableHigh: Math.max(near, far),
    late: a(-0.5),
    avoidBeyond: a(-1.0),
  };
}

/**
 * Three take-profit targets at 1 / 2 / 3.5 R (R = 1.5×ATR risk). Probabilities
 * are rough, decreasing, and scaled by confidence — explicitly estimates.
 */
function takeProfits(price, atrVal, direction, confidence = 60) {
  if (!(price > 0) || !(atrVal > 0) || (direction !== 'bullish' && direction !== 'bearish')) return null;
  const dir = direction === 'bullish' ? 1 : -1;
  const risk = 1.5 * atrVal;
  const conf = Math.max(20, Math.min(100, confidence)) / 70;
  return [1, 2, 3.5].map((rr, idx) => ({
    label: `TP${idx + 1}`,
    level: roundLike(price + dir * rr * risk, price),
    rr,
    probability: Math.round(Math.max(8, Math.min(80, (68 - idx * 24) * conf))),
  }));
}

/** Rough validity window of a setup on a timeframe (~3 bars). */
function expiresInMin(interval) {
  const m = INTERVAL_MIN[interval] || 15;
  return m * 3;
}

function roundLike(n, ref) {
  const abs = Math.abs(ref);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 4 : 8;
  const f = Math.pow(10, dp);
  return Math.round(n * f) / f;
}

module.exports = { entryZone, takeProfits, expiresInMin, INTERVAL_MIN };
