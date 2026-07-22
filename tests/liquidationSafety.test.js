'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeLiquidation } = require('../src/lib/liquidation');
const { computeSafety } = require('../src/lib/safety');

const approx = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('long liquidation formula', () => {
  const liq = computeLiquidation({ entry: 100, leverage: 10, side: 'long', mmr: 0.004 });
  // 100 * 0.9 / 0.996
  assert.ok(approx(liq, 90 / 0.996));
});

test('short liquidation formula', () => {
  const liq = computeLiquidation({ entry: 100, leverage: 10, side: 'short', mmr: 0.004 });
  // 100 * 1.1 / 1.004
  assert.ok(approx(liq, 110 / 1.004));
});

test('higher leverage moves liquidation closer to entry', () => {
  const near = computeLiquidation({ entry: 100, leverage: 25, side: 'long', mmr: 0.004 });
  const far = computeLiquidation({ entry: 100, leverage: 3, side: 'long', mmr: 0.004 });
  assert.ok(near > far); // for a long, closer to entry means higher price
});

test('safety buffer moves liq toward entry (conservative) for long', () => {
  const liq = 90; // below entry
  const s = computeSafety({ entry: 100, stop: 95, liq, side: 'long' });
  assert.ok(s.bufferedLiq > liq); // pushed up toward entry
  assert.ok(approx(s.bufferedLiq, 90 * 1.005));
});

test('safety buffer moves liq toward entry (conservative) for short', () => {
  const liq = 110; // above entry
  const s = computeSafety({ entry: 100, stop: 105, liq, side: 'short' });
  assert.ok(s.bufferedLiq < liq); // pulled down toward entry
  assert.ok(approx(s.bufferedLiq, 110 * 0.995));
});

test('ratio < 3 flags unsafe (10x too close)', () => {
  const liq = computeLiquidation({ entry: 100, leverage: 10, side: 'long', mmr: 0.004 });
  const s = computeSafety({ entry: 100, stop: 95, liq, side: 'long' });
  assert.ok(s.ratio < 3);
  assert.equal(s.safe, false);
});

test('ratio >= 3 passes (low leverage)', () => {
  const liq = computeLiquidation({ entry: 100, leverage: 3, side: 'long', mmr: 0.004 });
  const s = computeSafety({ entry: 100, stop: 95, liq, side: 'long' });
  assert.ok(s.ratio >= 3);
  assert.equal(s.safe, true);
});

test('buffered ratio is never higher than the unbuffered ratio', () => {
  const liq = computeLiquidation({ entry: 100, leverage: 5, side: 'long', mmr: 0.004 });
  const s = computeSafety({ entry: 100, stop: 95, liq, side: 'long' });
  const unbuffered = Math.abs(100 - liq) / Math.abs(100 - 95);
  assert.ok(s.ratio <= unbuffered + 1e-9);
});
