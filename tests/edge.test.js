'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyEdge } = require('../src/services/edgeService');

test('positive edge: enough trades and expectancy above threshold', () => {
  const e = classifyEdge({ count: 40, avgR: 0.3, winRate: 0.5 }, { minSample: 10, minExpectancy: 0 });
  assert.equal(e.verdict, 'positive');
});

test('negative edge: enough trades but losing expectancy', () => {
  const e = classifyEdge({ count: 40, avgR: -0.4, winRate: 0.2 }, { minSample: 10, minExpectancy: 0 });
  assert.equal(e.verdict, 'negative');
});

test('unproven: too few trades to judge', () => {
  const e = classifyEdge({ count: 3, avgR: 5, winRate: 1 }, { minSample: 10 });
  assert.equal(e.verdict, 'unproven');
});

test('unproven when no summary/avgR', () => {
  assert.equal(classifyEdge(null).verdict, 'unproven');
  assert.equal(classifyEdge({ count: 20, avgR: null }).verdict, 'unproven');
});

test('minExpectancy threshold is respected', () => {
  assert.equal(classifyEdge({ count: 30, avgR: 0.05 }, { minExpectancy: 0.1 }).verdict, 'negative');
  assert.equal(classifyEdge({ count: 30, avgR: 0.2 }, { minExpectancy: 0.1 }).verdict, 'positive');
});
