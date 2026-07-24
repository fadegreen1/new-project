'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sma, ema, rsi, bollinger, priorExtremes, percentileRankOfLast } = require('../src/lib/indicators');

const approx = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('sma warms up then averages correctly', () => {
  const r = sma([1, 2, 3, 4, 5], 3);
  assert.equal(r[0], null);
  assert.equal(r[1], null);
  assert.ok(approx(r[2], 2)); // (1+2+3)/3
  assert.ok(approx(r[3], 3));
  assert.ok(approx(r[4], 4));
});

test('ema seeds with sma and is bounded by the data', () => {
  const r = ema([1, 2, 3, 4, 5, 6], 3);
  assert.equal(r[1], null);
  assert.ok(approx(r[2], 2)); // seed = sma(1,2,3)
  // subsequent EMA values rise toward the newest prices
  assert.ok(r[5] > r[2] && r[5] < 6);
});

test('rsi of a strictly rising series is 100', () => {
  const vals = Array.from({ length: 30 }, (_, i) => i + 1);
  const r = rsi(vals, 14);
  assert.equal(r[13], null); // warmup
  assert.ok(approx(r[r.length - 1], 100));
});

test('rsi of a strictly falling series is 0', () => {
  const vals = Array.from({ length: 30 }, (_, i) => 100 - i);
  const r = rsi(vals, 14);
  assert.ok(approx(r[r.length - 1], 0));
});

test('rsi stays within [0,100]', () => {
  const vals = [44, 44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
  const r = rsi(vals, 14);
  r.forEach((v) => { if (v != null) assert.ok(v >= 0 && v <= 100); });
});

test('bollinger width is positive and narrows for calm data', () => {
  const calm = Array.from({ length: 25 }, () => 100 + (Math.random() - 0.5) * 0.1);
  const volatile = Array.from({ length: 25 }, (_, i) => 100 + (i % 2 ? 10 : -10));
  const wCalm = bollinger(calm, 20).width.at(-1);
  const wVol = bollinger(volatile, 20).width.at(-1);
  assert.ok(wCalm > 0 && wVol > 0);
  assert.ok(wVol > wCalm); // volatile series has wider bands
});

test('priorExtremes detects the prior range (excludes current bar)', () => {
  const highs = [10, 11, 12, 13, 20];
  const lows = [5, 6, 7, 8, 4];
  const { priorHigh, priorLow } = priorExtremes(highs, lows, 4);
  // at index 4, prior 4 bars are indices 0..3
  assert.equal(priorHigh[4], 13);
  assert.equal(priorLow[4], 5);
  // current close 20 > priorHigh 13 => a breakout
});

test('percentileRankOfLast finds a low-volatility squeeze', () => {
  const widths = [5, 5, 5, 5, 1]; // last value is the smallest
  assert.ok(approx(percentileRankOfLast(widths, 5), 0)); // nothing below it
});
