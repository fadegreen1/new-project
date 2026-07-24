'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectSignals } = require('../src/lib/signals');

// Helper: build candles from a close series (high/low derived tightly around close).
function candlesFromCloses(closes, pad = 0.001) {
  return {
    open: closes.slice(),
    high: closes.map((c) => c * (1 + pad)),
    low: closes.map((c) => c * (1 - pad)),
    close: closes.slice(),
    volume: closes.map(() => 1),
  };
}

test('returns none with too few candles', () => {
  const r = detectSignals(candlesFromCloses([1, 2, 3]));
  assert.equal(r.count, 0);
  assert.equal(r.bias, 'none');
});

test('strong uptrend fires a bullish breakout AND a bearish overbought (honest conflict)', () => {
  // 30 bars rising steadily, last bar makes a clear new high
  const closes = Array.from({ length: 30 }, (_, i) => 100 + i * 2);
  const r = detectSignals(candlesFromCloses(closes));
  const byKey = Object.fromEntries(r.signals.map((s) => [s.key, s]));
  assert.ok(byKey.breakout_up, 'expected breakout_up');
  assert.equal(byKey.breakout_up.direction, 'bullish');
  assert.ok(byKey.rsi_overbought, 'expected rsi_overbought');
  assert.equal(byKey.rsi_overbought.direction, 'bearish');
  // momentum (up) vs mean-reversion (down) genuinely conflict -> mixed, not fake consensus
  assert.equal(r.bias, 'mixed');
});

test('sharp downtrend fires a bearish breakdown AND a bullish oversold', () => {
  const closes = Array.from({ length: 30 }, (_, i) => 200 - i * 2);
  const r = detectSignals(candlesFromCloses(closes));
  const byKey = Object.fromEntries(r.signals.map((s) => [s.key, s]));
  assert.equal(byKey.breakout_down.direction, 'bearish');
  assert.equal(byKey.rsi_oversold.direction, 'bullish');
  assert.equal(r.bias, 'mixed');
});

test('flat then tiny range produces a squeeze (neutral)', () => {
  // long flat-ish series so Bollinger width collapses at the end
  const closes = [];
  for (let i = 0; i < 40; i++) closes.push(100 + Math.sin(i / 3) * 2); // earlier volatility
  for (let i = 0; i < 20; i++) closes.push(100 + (i % 2 ? 0.02 : -0.02)); // very tight end
  const r = detectSignals(candlesFromCloses(closes), { enabled: ['squeeze'] });
  assert.ok(r.signals.some((s) => s.key === 'squeeze'), 'expected a squeeze signal');
});

test('each signal has direction and detail', () => {
  const closes = Array.from({ length: 30 }, (_, i) => 100 + i * 2);
  const r = detectSignals(candlesFromCloses(closes));
  r.signals.forEach((s) => {
    assert.ok(['bullish', 'bearish', 'neutral'].includes(s.direction));
    assert.ok(typeof s.detail === 'string' && s.detail.length > 0);
  });
});
