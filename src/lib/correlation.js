'use strict';

/** Pearson correlation of two equal-length numeric arrays. Pure. */
function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 3) return null;
  const A = a.slice(a.length - n);
  const B = b.slice(b.length - n);
  const ma = mean(A);
  const mb = mean(B);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = A[i] - ma;
    const y = B[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  const den = Math.sqrt(da * db);
  return den === 0 ? 0 : round(num / den, 2);
}

/** Correlation of the two series' bar-to-bar returns (tail-aligned). */
function returnsCorrelation(closesA, closesB, lookback = 100) {
  if (!Array.isArray(closesA) || !Array.isArray(closesB)) return null;
  const ra = returns(closesA).slice(-lookback);
  const rb = returns(closesB).slice(-lookback);
  const n = Math.min(ra.length, rb.length);
  if (n < 5) return null;
  return pearson(ra.slice(-n), rb.slice(-n));
}

function returns(closes) {
  const out = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1]) out.push((closes[i] - closes[i - 1]) / closes[i - 1]);
  }
  return out;
}
function mean(a) { return a.reduce((s, x) => s + x, 0) / a.length; }
function round(n, dp) { const f = Math.pow(10, dp); return Math.round(n * f) / f; }

module.exports = { pearson, returnsCorrelation };
