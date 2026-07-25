'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { alignmentMatrix } = require('../src/lib/mtf');
const { pearson, returnsCorrelation } = require('../src/lib/correlation');
const { monteCarloFromTrades } = require('../src/lib/monteCarlo');

function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- MTF matrix ---
test('all timeframes up + bullish = 100% alignment', () => {
  const rows = ['Min5', 'Min15', 'Min30', 'Min60', 'Hour4', 'Day1'].map((tf) => ({ tf, trend: 'up' }));
  const m = alignmentMatrix(rows, 'bullish');
  assert.equal(m.alignmentPct, 100);
  assert.equal(m.strongest, 'Day1');
  assert.equal(m.weakest, null);
});

test('mixed timeframes give partial alignment and name the weakest', () => {
  const rows = [
    { tf: 'Min5', trend: 'down' }, { tf: 'Min15', trend: 'up' }, { tf: 'Min30', trend: 'up' },
    { tf: 'Min60', trend: 'up' }, { tf: 'Hour4', trend: 'range' }, { tf: 'Day1', trend: 'up' },
  ];
  const m = alignmentMatrix(rows, 'bullish');
  assert.ok(m.alignmentPct > 50 && m.alignmentPct < 100);
  assert.equal(m.weakest, 'Min5');
});

// --- correlation ---
test('identical series correlate at 1, inverse at -1', () => {
  const a = [1, 2, 3, 4, 5, 6];
  const b = [2, 4, 6, 8, 10, 12];
  const c = [6, 5, 4, 3, 2, 1];
  assert.equal(pearson(a, b), 1);
  assert.equal(pearson(a, c), -1);
});

test('returnsCorrelation of a coin with itself is ~1', () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 4) * 5 + i * 0.1);
  assert.ok(returnsCorrelation(closes, closes) > 0.99);
});

// --- Monte Carlo ---
test('all-winning trades: robustness 100%, positive expectancy', () => {
  const rs = Array.from({ length: 40 }, () => 1.5);
  const mc = monteCarloFromTrades(rs, { sims: 300 });
  assert.equal(mc.robustnessPct, 100);
  assert.ok(mc.expectancyMean > 0);
});

test('a losing distribution has low robustness', () => {
  const rs = Array.from({ length: 40 }, (_, i) => (i % 4 === 0 ? 1.5 : -1)); // 25% win, 1.5R
  const mc = monteCarloFromTrades(rs, { sims: 500 });
  assert.ok(mc.robustnessPct < 40);
});

test('Monte Carlo is deterministic with an injected RNG', () => {
  const rs = [1.5, -1, 1.5, -1, 2, -1, 1.5, -1, 1.5, -1];
  const a = monteCarloFromTrades(rs, { sims: 200, rng: mulberry32(7) });
  const b = monteCarloFromTrades(rs, { sims: 200, rng: mulberry32(7) });
  assert.deepEqual(a, b);
});

test('too few trades returns null', () => {
  assert.equal(monteCarloFromTrades([1, 2]), null);
});
