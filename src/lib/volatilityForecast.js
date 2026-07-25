'use strict';

const { atr } = require('./indicators');
const { INTERVAL_MIN } = require('./tradePlan');

/**
 * Expected price movement over 4h / 24h / 7d, from ATR scaled by the square root
 * of the number of bars in each horizon (a random-walk approximation). Returns
 * percentages. Pure; an estimate, not a promise.
 *
 * @returns {{atrPct:number, m4h:number, m24h:number, m7d:number}|null}
 */
function forecastVolatility(candles, interval = 'Min15') {
  const { high, low, close } = candles;
  const n = Array.isArray(close) ? close.length : 0;
  if (n < 30) return null;
  const a = atr(high, low, close, 14);
  const atrLast = a[n - 1];
  const price = close[n - 1];
  if (!atrLast || !price) return null;

  const atrPct = atrLast / price;
  const barMin = INTERVAL_MIN[interval] || 15;
  const move = (horizonMin) => round(atrPct * Math.sqrt(horizonMin / barMin) * 100, 2);

  return { atrPct: round(atrPct * 100, 3), m4h: move(240), m24h: move(1440), m7d: move(10080) };
}

function round(n, dp) { const f = Math.pow(10, dp); return Math.round(n * f) / f; }

module.exports = { forecastVolatility };
