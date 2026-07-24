'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { backtest } = require('../src/lib/backtest');

// Build candles from a close series with tight highs/lows around each close.
function candles(closes, pad = 0.001) {
  return {
    open: closes.slice(),
    high: closes.map((c) => c * (1 + pad)),
    low: closes.map((c) => c * (1 - pad)),
    close: closes.slice(),
    volume: closes.map(() => 1),
  };
}

test('returns an empty, safe result when history is too short', () => {
  const r = backtest(candles([1, 2, 3, 4, 5]));
  assert.equal(r.summary.count, 0);
  assert.equal(r.summary.winRate, null);
  assert.ok(r.note);
});

test('a persistent uptrend produces profitable long trades (expectancy > 0)', () => {
  // 260 bars compounding up ~0.6%/bar so ATR targets above get hit before stops
  const closes = [];
  let p = 100;
  for (let i = 0; i < 260; i++) { closes.push(p); p *= 1.006; }
  const r = backtest(candles(closes), { windowSize: 120, maxHold: 20, rr: 1.5 });
  assert.ok(r.summary.count > 0, 'should take trades');
  assert.ok(r.summary.avgR > 0, 'expectancy should be positive in a clean uptrend');
  assert.ok(r.summary.winRate > 0.5);
});

test('a persistent downtrend produces profitable short trades', () => {
  const closes = [];
  let p = 100;
  for (let i = 0; i < 260; i++) { closes.push(p); p *= 0.994; }
  const r = backtest(candles(closes), { windowSize: 120, maxHold: 20, rr: 1.5 });
  assert.ok(r.summary.count > 0);
  assert.ok(r.summary.avgR > 0);
  assert.ok(r.trades.every((t) => t.direction === 'bearish'));
});

test('result exposes score-band and per-signal breakdowns', () => {
  const closes = [];
  let p = 100;
  for (let i = 0; i < 260; i++) { closes.push(p); p *= 1.006; }
  const r = backtest(candles(closes), { windowSize: 120 });
  assert.ok('byScoreBand' in r && 'bySignal' in r);
  assert.ok(Object.keys(r.byScoreBand).length === 3);
  // every trade's R is bounded below by -1 (stop) minus any fee
  assert.ok(r.trades.every((t) => t.R >= -1.01));
});

test('fees reduce expectancy', () => {
  const closes = [];
  let p = 100;
  for (let i = 0; i < 260; i++) { closes.push(p); p *= 1.006; }
  const noFee = backtest(candles(closes), { windowSize: 120, feeR: 0 });
  const withFee = backtest(candles(closes), { windowSize: 120, feeR: 0.1 });
  assert.ok(withFee.summary.avgR < noFee.summary.avgR);
});
