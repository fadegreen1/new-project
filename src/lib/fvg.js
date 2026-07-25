'use strict';

/**
 * Fair Value Gap (3-candle imbalance) detection.
 *   Bullish FVG: low[i] > high[i-2]  (an up-gap price may return to fill)
 *   Bearish FVG: high[i] < low[i-2]  (a down-gap)
 * A gap is "filled" once a later bar trades back into it. Unfilled gaps act as
 * magnets / support-resistance. Pure.
 *
 * @returns {{count:number, unfilled:number, nearestBelow:object|null, nearestAbove:object|null}}
 */
function detectFVGs(candles, { lookback = 120 } = {}) {
  const { high, low, close } = candles;
  const n = Array.isArray(close) ? close.length : 0;
  if (n < 5) return { count: 0, unfilled: 0, nearestBelow: null, nearestAbove: null };

  const start = Math.max(2, n - lookback);
  const gaps = [];
  for (let i = start; i < n; i++) {
    if (low[i] > high[i - 2]) gaps.push({ type: 'bullish', bottom: high[i - 2], top: low[i], index: i });
    else if (high[i] < low[i - 2]) gaps.push({ type: 'bearish', bottom: high[i], top: low[i - 2], index: i });
  }

  const price = close[n - 1];
  for (const g of gaps) {
    let filled = false;
    for (let j = g.index + 1; j < n; j++) {
      if (g.type === 'bullish' && low[j] <= g.bottom) { filled = true; break; }
      if (g.type === 'bearish' && high[j] >= g.top) { filled = true; break; }
    }
    g.filled = filled;
    g.mid = (g.top + g.bottom) / 2;
    g.distancePct = round(((g.mid - price) / price) * 100, 2);
  }

  const unfilled = gaps.filter((g) => !g.filled);
  const nearestBelow = unfilled.filter((g) => g.mid < price).sort((a, b) => b.mid - a.mid)[0] || null;
  const nearestAbove = unfilled.filter((g) => g.mid > price).sort((a, b) => a.mid - b.mid)[0] || null;

  return { count: gaps.length, unfilled: unfilled.length, nearestBelow: clean(nearestBelow), nearestAbove: clean(nearestAbove) };
}

function clean(g) {
  if (!g) return null;
  return { type: g.type, top: g.top, bottom: g.bottom, mid: g.mid, distancePct: g.distancePct };
}
function round(n, dp) { const f = Math.pow(10, dp); return Math.round(n * f) / f; }

module.exports = { detectFVGs };
