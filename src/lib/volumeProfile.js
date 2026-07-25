'use strict';

/**
 * Volume Profile from candles: POC (point of control), and the value area
 * (VAH/VAL) containing ~70% of volume. Approximate — each candle's volume is
 * placed at its typical price (no intrabar tick data) — but enough to tell where
 * price sits relative to value, which acts as support/resistance context.
 *
 * @returns {{poc:number, vah:number, val:number, location:string, price:number}|null}
 */
function computeVolumeProfile(candles, { bins = 24, valueAreaPct = 0.7 } = {}) {
  const { high, low, close, volume = [] } = candles;
  const n = Array.isArray(close) ? close.length : 0;
  if (n < 20) return null;

  const lo = Math.min(...low);
  const hi = Math.max(...high);
  if (!(hi > lo)) return null;
  const binSize = (hi - lo) / bins;

  const vol = new Array(bins).fill(0);
  for (let i = 0; i < n; i++) {
    const v = volume[i] || 1;
    const tp = (high[i] + low[i] + close[i]) / 3;
    let b = Math.floor((tp - lo) / binSize);
    if (b >= bins) b = bins - 1;
    if (b < 0) b = 0;
    vol[b] += v;
  }

  let pocIdx = 0;
  for (let i = 1; i < bins; i++) if (vol[i] > vol[pocIdx]) pocIdx = i;

  const total = vol.reduce((s, x) => s + x, 0);
  let included = vol[pocIdx];
  let loI = pocIdx;
  let hiI = pocIdx;
  while (included < total * valueAreaPct && (loI > 0 || hiI < bins - 1)) {
    const below = loI > 0 ? vol[loI - 1] : -1;
    const above = hiI < bins - 1 ? vol[hiI + 1] : -1;
    if (above >= below) { hiI++; included += vol[hiI]; } else { loI--; included += vol[loI]; }
  }

  const poc = lo + (pocIdx + 0.5) * binSize;
  const val = lo + loI * binSize;
  const vah = lo + (hiI + 1) * binSize;
  const price = close[n - 1];
  const location = price > vah ? 'above value' : price < val ? 'below value' : 'inside value';

  return { poc: round(poc, price), vah: round(vah, price), val: round(val, price), location, price };
}

function round(n, ref) {
  const abs = Math.abs(ref);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 4 : 8;
  const f = Math.pow(10, dp);
  return Math.round(n * f) / f;
}

module.exports = { computeVolumeProfile };
