'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computePositionSize } = require('../src/lib/positionSizer');

test('position size: canonical example', () => {
  const r = computePositionSize({
    balance: 10000, riskPct: 1, entry: 100, stop: 95, leverage: 10, side: 'long',
  });
  assert.equal(r.riskAmount, 100);
  assert.equal(r.stopDistance, 0.05);
  assert.equal(r.notional, 2000);
  assert.equal(r.quantity, 20);
  assert.equal(r.margin, 200);
});

test('leverage does NOT change risk, notional, or quantity — only margin', () => {
  const base = { balance: 10000, riskPct: 1, entry: 100, stop: 95, side: 'long' };
  const a = computePositionSize({ ...base, leverage: 10 });
  const b = computePositionSize({ ...base, leverage: 20 });

  assert.equal(a.riskAmount, b.riskAmount);
  assert.equal(a.notional, b.notional);
  assert.equal(a.quantity, b.quantity);
  // Only margin differs, halving as leverage doubles.
  assert.equal(a.margin, 200);
  assert.equal(b.margin, 100);
});

test('loss at stop equals the intended risk amount', () => {
  const r = computePositionSize({
    balance: 25000, riskPct: 2, entry: 2000, stop: 1900, leverage: 5, side: 'long',
  });
  const lossAtStop = r.quantity * Math.abs(2000 - 1900);
  assert.ok(Math.abs(lossAtStop - r.riskAmount) < 1e-9);
});

test('short side sizes symmetrically', () => {
  const r = computePositionSize({
    balance: 10000, riskPct: 1, entry: 100, stop: 105, leverage: 10, side: 'short',
  });
  assert.equal(r.riskAmount, 100);
  assert.equal(r.stopDistance, 0.05);
  assert.equal(r.notional, 2000);
});

test('rejects a stop on the wrong side of entry', () => {
  assert.throws(
    () => computePositionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 105, leverage: 10, side: 'long' }),
    /stop must be below entry/
  );
  assert.throws(
    () => computePositionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 95, leverage: 10, side: 'short' }),
    /stop must be above entry/
  );
});

test('rejects invalid inputs', () => {
  assert.throws(() => computePositionSize({ balance: -1, riskPct: 1, entry: 100, stop: 95, leverage: 10, side: 'long' }), /balance/);
  assert.throws(() => computePositionSize({ balance: 1000, riskPct: 0, entry: 100, stop: 95, leverage: 10, side: 'long' }), /riskPct/);
  assert.throws(() => computePositionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 100, leverage: 10, side: 'long' }), /differ/);
  assert.throws(() => computePositionSize({ balance: 1000, riskPct: 1, entry: 100, stop: 95, leverage: 0.5, side: 'long' }), /leverage/);
});
