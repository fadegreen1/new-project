'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyFunding, positioningAdjust } = require('../src/lib/positioning');

test('classifies funding level and crowd side', () => {
  assert.equal(classifyFunding(0.0001).level, 'normal');
  assert.equal(classifyFunding(0.0005).level, 'elevated');
  assert.equal(classifyFunding(0.001).level, 'extreme');
  assert.equal(classifyFunding(0.001).state, 'longs');
  assert.equal(classifyFunding(-0.001).state, 'shorts');
  assert.equal(classifyFunding(null).state, 'unknown');
});

test('bullish setup into very crowded longs is penalised and flags squeeze', () => {
  const r = positioningAdjust({ fundingRate: 0.001, direction: 'bullish' });
  assert.ok(r.adjust < 0);
  assert.equal(r.squeezeRisk, true);
});

test('bearish setup into very crowded shorts is penalised', () => {
  const r = positioningAdjust({ fundingRate: -0.001, direction: 'bearish' });
  assert.ok(r.adjust < 0);
  assert.equal(r.squeezeRisk, true);
});

test('setup against an extreme crowd gets squeeze-fuel boost', () => {
  const bull = positioningAdjust({ fundingRate: -0.001, direction: 'bullish' }); // shorts crowded, bullish
  assert.ok(bull.adjust > 0);
  const bear = positioningAdjust({ fundingRate: 0.001, direction: 'bearish' }); // longs crowded, bearish
  assert.ok(bear.adjust > 0);
});

test('normal funding does not move the score', () => {
  const r = positioningAdjust({ fundingRate: 0.0001, direction: 'bullish' });
  assert.equal(r.adjust, 0);
  assert.equal(r.note, null);
});
