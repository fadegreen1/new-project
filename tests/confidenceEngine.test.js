'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { blendConfidence, gradeFor, deriveFactors } = require('../src/lib/confidence');
const { classifyRegime } = require('../src/lib/marketRegime');
const { fakeoutProbability } = require('../src/lib/fakeout');
const { entryZone, takeProfits, expiresInMin } = require('../src/lib/tradePlan');
const { explainSetup } = require('../src/lib/explain');

function candlesFromCloses(closes, pad = 0.002, vols) {
  return {
    open: closes.slice(),
    high: closes.map((c) => c * (1 + pad)),
    low: closes.map((c) => c * (1 - pad)),
    close: closes.slice(),
    volume: vols || closes.map(() => 1),
  };
}

// --- confidence blend ---
test('all-strong factors give high confidence; all-weak give low', () => {
  const strong = {}; const weak = {};
  ['trend', 'htf', 'btc', 'volume', 'funding', 'oi', 'edge', 'volatility', 'fakeout', 'regime'].forEach((k) => {
    strong[k] = { label: k, value: 1 }; weak[k] = { label: k, value: 0 };
  });
  assert.equal(blendConfidence(strong).confidence, 100);
  assert.equal(blendConfidence(weak).confidence, 0);
});

test('confidence does not simply mirror the score (different inputs move it)', () => {
  // same "score-ish" trend but a negative historical edge should pull confidence down
  const base = { trend: { value: 1 }, edge: { value: 1 } };
  const withBadEdge = { trend: { value: 1 }, edge: { value: 0.1 } };
  assert.ok(blendConfidence(base).confidence > blendConfidence(withBadEdge).confidence);
});

test('grade maps confidence and demotes proven-negative edge', () => {
  assert.equal(gradeFor(90, 'positive'), 'A+');
  assert.equal(gradeFor(70, 'unproven'), 'B');
  assert.equal(gradeFor(90, 'negative'), 'A'); // demoted from A+
});

test('deriveFactors penalises counter-trend and negative edge', () => {
  const f = deriveFactors({ direction: 'bullish', counterTrend: true, edge: { verdict: 'negative', avgR: -0.5, count: 30 }, regime: { trend: 'down', volatility: 'normal', label: 'Trending Bearish' } });
  assert.ok(f.trend.value < 0.3);
  assert.ok(f.edge.value < 0.3);
});

// --- regime ---
test('classifyRegime detects an uptrend', () => {
  const closes = Array.from({ length: 80 }, (_, i) => 100 + i);
  const r = classifyRegime(candlesFromCloses(closes));
  assert.equal(r.trend, 'up');
  assert.match(r.label, /Trending Bullish/);
});

// --- fakeout ---
test('a clean strong breakout bar has low fakeout probability', () => {
  const closes = Array.from({ length: 40 }, (_, i) => 100 + i);
  const c = candlesFromCloses(closes, 0.0005, closes.map(() => 5));
  const r = fakeoutProbability(c, { direction: 'bullish' });
  assert.ok(r.probability <= 0.4);
});

test('a big-wick, low-volume bar that closed back inside flags a fakeout', () => {
  const closes = Array.from({ length: 40 }, () => 100);
  const c = candlesFromCloses(closes, 0.001, closes.map(() => 1));
  // last bar: huge upper wick, tiny body, low volume, closed below prior high
  const i = c.close.length - 1;
  c.open[i] = 100; c.close[i] = 100.1; c.high[i] = 106; c.low[i] = 99.9; c.volume[i] = 0.1;
  const r = fakeoutProbability(c, { direction: 'bullish' });
  assert.ok(r.probability >= 0.5, `expected high fakeout prob, got ${r.probability}`);
});

// --- trade plan ---
test('entry zone and TPs sit on the correct side for a long', () => {
  const z = entryZone(100, 2, 'bullish');
  // ideal is a pullback below price; chasing higher gets worse: late > price, avoid highest
  assert.ok(z.ideal < 100 && z.late > 100 && z.avoidBeyond > z.late);
  const tps = takeProfits(100, 2, 'bullish', 80);
  assert.ok(tps[0].level < tps[1].level && tps[1].level < tps[2].level);
  assert.ok(tps[0].probability > tps[2].probability);
});

test('signal expiry scales with timeframe', () => {
  assert.ok(expiresInMin('Hour4') > expiresInMin('Min15'));
});

// --- explanation ---
test('explanation reads as a sentence and mentions key facts', () => {
  const text = explainSetup({
    symbol: 'SOL_USDT', direction: 'bullish', grade: 'A', confidence: 88, withTrend: true, volumeConfirmed: true,
    context: { htfRegime: 'uptrend', htfInterval: 'Hour1', htfAligned: true, btcRegime: 'uptrend' },
    edge: { verdict: 'positive', avgR: 1.6 }, fakeout: { probability: 0.12 },
    regimeDetail: { label: 'Trending Bullish' },
  });
  assert.match(text, /SOL\/USDT/);
  assert.match(text, /88% confidence/);
  assert.match(text, /\+1\.6R/);
  assert.ok(text.length > 60);
});
