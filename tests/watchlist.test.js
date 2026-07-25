'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const wl = require('../src/services/watchlistService');
const { escapeHtml } = require('../src/lib/telegram');

// No Mongo in tests -> the service uses its in-memory fallback. Unique chat ids
// keep tests independent.

test('add stores a normalized (uppercased) symbol', async () => {
  const chat = 'test-1';
  const r = await wl.add(chat, 'sol_usdt');
  assert.ok(r.ok);
  assert.deepEqual(await wl.getSymbols(chat), ['SOL_USDT']);
});

test('adding a duplicate does not double it', async () => {
  const chat = 'test-2';
  await wl.add(chat, 'BTC_USDT');
  const r = await wl.add(chat, 'btc_usdt');
  assert.ok(r.ok);
  assert.equal((await wl.getSymbols(chat)).length, 1);
});

test('remove takes a symbol off the list', async () => {
  const chat = 'test-3';
  await wl.add(chat, 'ETH_USDT');
  await wl.add(chat, 'XRP_USDT');
  const r = await wl.remove(chat, 'eth_usdt');
  assert.ok(r.removed);
  assert.deepEqual(await wl.getSymbols(chat), ['XRP_USDT']);
});

test('add rejects an empty symbol', async () => {
  const r = await wl.add('test-4', '');
  assert.equal(r.ok, false);
});

test('getEffective falls back to the default watchlist when empty', async () => {
  const eff = await wl.getEffective('never-seen-chat');
  assert.ok(Array.isArray(eff) && eff.length > 0);
});

test('escapeHtml neutralizes angle brackets and ampersands', () => {
  assert.equal(escapeHtml('<b>&x</b>'), '&lt;b&gt;&amp;x&lt;/b&gt;');
});
