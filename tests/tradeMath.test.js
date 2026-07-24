'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { estimatePnl } = require('../src/lib/tradeMath');

test('long pnl = (exit - entry) * size', () => {
  assert.equal(estimatePnl({ entry: 100, exit: 110, size: 2, side: 'long' }), 20);
  assert.equal(estimatePnl({ entry: 100, exit: 90, size: 2, side: 'long' }), -20);
});

test('short pnl = (entry - exit) * size', () => {
  assert.equal(estimatePnl({ entry: 100, exit: 90, size: 2, side: 'short' }), 20);
  assert.equal(estimatePnl({ entry: 100, exit: 110, size: 2, side: 'short' }), -20);
});

test('leverage is irrelevant to pnl (not a parameter)', () => {
  // Same trade, no leverage term — pnl depends only on price move and size.
  assert.equal(estimatePnl({ entry: 60000, exit: 61000, size: 0.05, side: 'long' }), 50);
});

test('returns null on insufficient input', () => {
  assert.equal(estimatePnl({ entry: 100, exit: undefined, size: 2, side: 'long' }), null);
  assert.equal(estimatePnl({ entry: 100, exit: 110, size: 2, side: 'x' }), null);
});
