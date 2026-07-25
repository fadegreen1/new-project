'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Stub MEXC HTTP so the whole scan pipeline runs without network — this would
// have caught the "opts is not defined" runtime bug that unit tests missed.
function jsonRes(obj) { return Promise.resolve({ ok: true, status: 200, statusText: 'OK', json: async () => obj }); }
function fakeMexcFetch(url) {
  url = String(url);
  if (url.includes('/contract/kline/')) {
    const n = 200; const time = [], open = [], close = [], high = [], low = [], vol = [];
    let p = 100;
    for (let i = 0; i < n; i++) { p *= 1.003; time.push(i); open.push(p); close.push(p); high.push(p * 1.002); low.push(p * 0.998); vol.push(i === n - 1 ? 10 : 1); }
    return jsonRes({ success: true, code: 0, data: { time, open, close, high, low, vol } });
  }
  if (url.includes('/contract/ticker')) return jsonRes({ success: true, data: { symbol: 'BTC_USDT', lastPrice: 100, fairPrice: 100, indexPrice: 100, holdVol: 1000 } });
  if (url.includes('/contract/funding_rate')) return jsonRes({ success: true, data: { fundingRate: 0.0001, nextSettleTime: 0 } });
  return jsonRes({ success: true, data: {} });
}

test('scanSymbol runs the full confidence pipeline end to end', async () => {
  const realFetch = global.fetch;
  global.fetch = fakeMexcFetch;
  try {
    const { scanSymbol } = require('../src/services/scanService');
    const btcCloses = Array.from({ length: 200 }, (_, i) => 100 * Math.pow(1.003, i));
    const r = await scanSymbol('ETH_USDT', { interval: 'Min15', edgeMode: 'off', market: { btcRegime: 'uptrend', btcCloses } });
    assert.equal(r.symbol, 'ETH_USDT');
    assert.ok(r.score >= 0 && r.score <= 100);
    assert.ok(r.confidence != null, 'confidence should be computed');
    assert.ok(typeof r.grade === 'string');
    assert.ok(r.regimeDetail && r.structure && r.explanation);
  } finally {
    global.fetch = realFetch;
  }
});

test('scanWatchlist returns results, not errors, with the stub', async () => {
  const realFetch = global.fetch;
  global.fetch = fakeMexcFetch;
  try {
    const { scanWatchlist } = require('../src/services/scanService');
    const out = await scanWatchlist(['BTC_USDT', 'ETH_USDT'], { interval: 'Min15', edgeMode: 'off' });
    assert.equal(out.errors.length, 0, `expected no errors, got: ${JSON.stringify(out.errors)}`);
    assert.equal(out.results.length, 2);
  } finally {
    global.fetch = realFetch;
  }
});
