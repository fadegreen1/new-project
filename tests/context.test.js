'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { higherTimeframe, marketFilterAdjust, htfAdjust } = require('../src/lib/context');

test('maps scan timeframe to a higher one', () => {
  assert.equal(higherTimeframe('Min15'), 'Hour1');
  assert.equal(higherTimeframe('Min60'), 'Hour4');
  assert.equal(higherTimeframe('Day1'), null);
});

test('BTC filter penalises fighting the market, rewards trading with it', () => {
  assert.ok(marketFilterAdjust({ symbol: 'ETH_USDT', direction: 'bullish', btcRegime: 'downtrend' }).adjust < 0);
  assert.ok(marketFilterAdjust({ symbol: 'ETH_USDT', direction: 'bullish', btcRegime: 'uptrend' }).adjust > 0);
  assert.ok(marketFilterAdjust({ symbol: 'ETH_USDT', direction: 'bearish', btcRegime: 'uptrend' }).adjust < 0);
});

test('BTC filter does not apply to BTC itself', () => {
  assert.equal(marketFilterAdjust({ symbol: 'BTC_USDT', direction: 'bullish', btcRegime: 'downtrend' }).adjust, 0);
});

test('higher-timeframe confirmation boosts alignment, penalises conflict', () => {
  assert.ok(htfAdjust({ direction: 'bullish', htfRegime: 'uptrend' }).adjust > 0);
  assert.ok(htfAdjust({ direction: 'bullish', htfRegime: 'downtrend' }).adjust < 0);
  assert.ok(htfAdjust({ direction: 'bearish', htfRegime: 'downtrend' }).adjust > 0);
});

test('neutral or missing context is a no-op', () => {
  assert.equal(htfAdjust({ direction: 'neutral', htfRegime: 'uptrend' }).adjust, 0);
  assert.equal(marketFilterAdjust({ symbol: 'ETH_USDT', direction: 'bullish', btcRegime: null }).adjust, 0);
});
