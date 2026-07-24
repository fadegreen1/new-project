'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { sign, buildParamString } = require('../src/lib/mexcPrivate');

test('buildParamString sorts keys and joins as query string', () => {
  assert.equal(buildParamString({ b: 2, a: 1, c: 3 }), 'a=1&b=2&c=3');
  assert.equal(buildParamString({}), '');
  // undefined/null params are dropped
  assert.equal(buildParamString({ a: 1, b: undefined, c: null }), 'a=1');
});

test('sign matches HMAC-SHA256(accessKey + reqTime + params, secret)', () => {
  const secret = 'test-secret';
  const key = 'test-key';
  const reqTime = '1700000000000';
  const params = 'symbol=BTC_USDT';
  const expected = crypto
    .createHmac('sha256', secret)
    .update(key + reqTime + params)
    .digest('hex');
  assert.equal(sign(secret, key, reqTime, params), expected);
});

test('signature is deterministic and 64 hex chars', () => {
  const s = sign('s', 'k', '1', 'a=1');
  assert.match(s, /^[0-9a-f]{64}$/);
  assert.equal(sign('s', 'k', '1', 'a=1'), s);
});
