'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTierTable, selectMmr } = require('../src/lib/mexcClient');

const approx = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

const detail = {
  symbol: 'BTC_USDT',
  maintenanceMarginRate: 0.004,
  contractSize: 0.0001,
  riskBaseVol: 8000,
  riskIncrVol: 8000,
  riskIncrMmr: 0.005,
  riskLevelLimit: 3,
};

test('reconstructs tiered ladder from contract detail (no hardcoding)', () => {
  const t = buildTierTable(detail);
  assert.equal(t.tiered, true);
  assert.equal(t.tiers.length, 3);
  t.tiers.forEach((x, i) => assert.ok(approx(x.mmr, [0.004, 0.009, 0.014][i])));
  assert.deepEqual(t.tiers.map((x) => x.maxVol), [8000, 16000, 24000]);
});

test('selects tier by calculated notional at a reference price', () => {
  const t = buildTierTable(detail);
  const price = 50000;
  // maxNotional per tier: 40k, 80k, 120k
  assert.ok(approx(selectMmr(t, 2000, price).mmr, 0.004));
  assert.ok(approx(selectMmr(t, 50000, price).mmr, 0.009));
  assert.ok(approx(selectMmr(t, 100000, price).mmr, 0.014));
});

test('notional beyond the top tier uses the highest MMR and flags it', () => {
  const t = buildTierTable(detail);
  const sel = selectMmr(t, 500000, 50000);
  assert.ok(approx(sel.mmr, 0.014));
  assert.equal(sel.beyondMaxTier, true);
});

test('missing ladder fields => honest single-tier (base MMR), tiered:false', () => {
  const t = buildTierTable({ symbol: 'X_USDT', maintenanceMarginRate: 0.005, contractSize: 1 });
  assert.equal(t.tiered, false);
  assert.equal(t.tiers.length, 1);
  assert.equal(t.tiers[0].maxVol, Infinity);
  assert.equal(selectMmr(t, 999999, 100).mmr, 0.005);
});

test('rejects detail with no usable MMR (never guesses)', () => {
  assert.throws(() => buildTierTable({ symbol: 'X_USDT', contractSize: 1 }), /maintenanceMarginRate/);
});
