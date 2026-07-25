'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { toApiSymbol, toDisplaySymbol } = require('../src/lib/symbol');

test('toApiSymbol accepts slash or underscore and returns the API form', () => {
  assert.equal(toApiSymbol('btc/usdt'), 'BTC_USDT');
  assert.equal(toApiSymbol('BTC_USDT'), 'BTC_USDT');
  assert.equal(toApiSymbol('  sol/usdt  '), 'SOL_USDT');
  assert.equal(toApiSymbol(''), '');
  assert.equal(toApiSymbol(null), '');
});

test('toDisplaySymbol returns the slash form', () => {
  assert.equal(toDisplaySymbol('BTC_USDT'), 'BTC/USDT');
  assert.equal(toDisplaySymbol('btc/usdt'), 'BTC/USDT');
});

test('round-trips are stable', () => {
  assert.equal(toDisplaySymbol(toApiSymbol('eth/usdt')), 'ETH/USDT');
  assert.equal(toApiSymbol(toDisplaySymbol('DOGE_USDT')), 'DOGE_USDT');
});
