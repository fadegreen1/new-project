'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeVolumeProfile } = require('../src/lib/volumeProfile');
const { detectFVGs } = require('../src/lib/fvg');
const { currentSession } = require('../src/lib/session');
const { forecastVolatility } = require('../src/lib/volatilityForecast');
const { riskOfRuin, suggestRisk } = require('../src/lib/riskOfRuin');

function candles(closes, pad = 0.003, vols) {
  return {
    open: closes.slice(),
    high: closes.map((c) => c * (1 + pad)),
    low: closes.map((c) => c * (1 - pad)),
    close: closes.slice(),
    volume: vols || closes.map(() => 1),
  };
}

// --- volume profile ---
test('volume profile finds POC near the most-traded price and locates price', () => {
  const closes = [];
  for (let i = 0; i < 60; i++) closes.push(100 + (i % 5)); // hovers 100-104
  const vols = closes.map((c) => (Math.abs(c - 102) < 0.5 ? 50 : 1)); // heavy volume at 102
  const vp = computeVolumeProfile(candles(closes, 0.002, vols));
  assert.ok(vp);
  assert.ok(Math.abs(vp.poc - 102) < 2, `POC ~102, got ${vp.poc}`);
  assert.ok(['above value', 'inside value', 'below value'].includes(vp.location));
  assert.ok(vp.val <= vp.poc && vp.poc <= vp.vah);
});

// --- FVG ---
test('detects an unfilled bullish fair value gap', () => {
  // build a clean up-gap: bar i-2 high well below bar i low, no later fill
  const closes = Array.from({ length: 30 }, (_, i) => 100 + i); // steadily up
  const c = candles(closes, 0.001);
  const r = detectFVGs(c);
  assert.ok(r.count > 0, 'should detect gaps in a steady rally');
  // in a persistent uptrend the nearest unfilled gap should sit below price
  assert.ok(r.nearestBelow == null || r.nearestBelow.type === 'bullish');
});

// --- session ---
test('session maps UTC hours', () => {
  assert.equal(currentSession(new Date(Date.UTC(2025, 0, 1, 14))).name, 'London/New York overlap');
  assert.equal(currentSession(new Date(Date.UTC(2025, 0, 1, 3))).name, 'Asian (Tokyo)');
  assert.equal(currentSession(new Date(Date.UTC(2025, 0, 1, 22))).typicalVolatility, 'low');
});

// --- volatility forecast ---
test('volatility forecast grows with horizon', () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 3);
  const f = forecastVolatility(candles(closes), 'Min15');
  assert.ok(f && f.m4h > 0 && f.m24h > f.m4h && f.m7d > f.m24h);
});

// --- risk of ruin ---
test('risk of ruin: higher risk % and worse edge raise ruin probability', () => {
  const safe = riskOfRuin({ winRate: 0.6, payoffRatio: 1.5, riskFraction: 0.005, sims: 600 });
  const reckless = riskOfRuin({ winRate: 0.4, payoffRatio: 1, riskFraction: 0.05, sims: 600 });
  assert.ok(reckless.riskOfRuinPct > safe.riskOfRuinPct);
  assert.ok(safe.riskOfRuinPct >= 0 && reckless.riskOfRuinPct <= 100);
});

test('risk of ruin is deterministic with an injected RNG', () => {
  const rng = mulberry32(42);
  const rng2 = mulberry32(42);
  const a = riskOfRuin({ winRate: 0.5, payoffRatio: 1, riskFraction: 0.02, sims: 300, rng });
  const b = riskOfRuin({ winRate: 0.5, payoffRatio: 1, riskFraction: 0.02, sims: 300, rng: rng2 });
  assert.deepEqual(a, b);
});

test('suggestRisk returns a positive percentage', () => {
  const r = suggestRisk({ winRate: 0.55, payoffRatio: 1.4 });
  assert.ok(r > 0 && r <= 3);
});

function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
