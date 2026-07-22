'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeReview } = require('../src/lib/journalStats');

const approx = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

const entries = [
  { pnl: 100, convictionSource: 'own' },
  { pnl: 200, convictionSource: 'own' },
  { pnl: -50, convictionSource: 'own' },
  { pnl: -100, convictionSource: 'borrowed' },
  { pnl: -80, convictionSource: 'social' },
  { pnl: 40, convictionSource: 'social' },
  { pnl: null, convictionSource: 'own' }, // open — excluded
];

test('overall win rate, avg win/loss, expectancy', () => {
  const r = computeReview(entries);
  assert.equal(r.closedTrades, 6);
  assert.equal(r.openTrades, 1);
  // wins: 100,200,40 => 3 ; losses: -50,-100,-80 => 3 ; decided 6
  assert.ok(approx(r.overall.winRate, 0.5));
  assert.ok(approx(r.overall.avgWin, (100 + 200 + 40) / 3));
  assert.ok(approx(r.overall.avgLoss, (50 + 100 + 80) / 3));
  const expExpectancy = 0.5 * ((100 + 200 + 40) / 3) - 0.5 * ((50 + 100 + 80) / 3);
  assert.ok(approx(r.overall.expectancy, expExpectancy));
});

test('breakdown by conviction source', () => {
  const r = computeReview(entries);
  // own closed: 100,200,-50 => 2 wins 1 loss => winRate 2/3
  assert.ok(approx(r.byConvictionSource.own.winRate, 2 / 3));
  // borrowed: single loss => winRate 0
  assert.ok(approx(r.byConvictionSource.borrowed.winRate, 0));
  // social: 40 win, -80 loss => winRate 0.5
  assert.ok(approx(r.byConvictionSource.social.winRate, 0.5));
});

test('no decided trades => null win rate, not a divide-by-zero', () => {
  const r = computeReview([{ pnl: null, convictionSource: 'own' }, { pnl: 0, convictionSource: 'own' }]);
  assert.equal(r.overall.winRate, null);
  assert.equal(r.overall.expectancy, null);
});
