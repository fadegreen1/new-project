'use strict';

const { isDbReady } = require('../config/db');
const ChatWatchlist = require('../models/ChatWatchlist');
const { DEFAULT_WATCHLIST } = require('./scanService');

const MAX_SYMBOLS = 15;
const mem = new Map(); // chatId -> symbols[] (fallback when Mongo is down)

const { toApiSymbol } = require('../lib/symbol');

function normalize(sym) {
  return toApiSymbol(sym);
}

/** A chat's saved symbols, or [] if none saved. */
async function getSymbols(chatId) {
  const id = String(chatId);
  if (isDbReady()) {
    try {
      const doc = await ChatWatchlist.findOne({ chatId: id }).lean();
      if (doc) return doc.symbols || [];
    } catch { /* fall back */ }
  }
  return mem.get(id) || [];
}

/** Symbols to scan for a chat: their saved list, or the default if empty. */
async function getEffective(chatId) {
  const saved = await getSymbols(chatId);
  return saved.length ? saved : DEFAULT_WATCHLIST.slice();
}

async function save(id, symbols) {
  mem.set(id, symbols);
  if (isDbReady()) {
    try {
      await ChatWatchlist.findOneAndUpdate({ chatId: id }, { symbols, updatedAt: new Date() }, { upsert: true });
    } catch { /* best-effort */ }
  }
}

async function add(chatId, symbol) {
  const id = String(chatId);
  const sym = normalize(symbol);
  if (!sym) return { ok: false, error: 'Give a symbol, e.g. /watch BTC_USDT' };
  const list = await getSymbols(id);
  if (list.includes(sym)) return { ok: true, symbols: list, note: `${sym} is already on your watchlist.` };
  if (list.length >= MAX_SYMBOLS) return { ok: false, error: `Watchlist is full (max ${MAX_SYMBOLS}).` };
  const next = [...list, sym];
  await save(id, next);
  return { ok: true, symbols: next };
}

async function remove(chatId, symbol) {
  const id = String(chatId);
  const sym = normalize(symbol);
  const list = await getSymbols(id);
  const next = list.filter((s) => s !== sym);
  await save(id, next);
  return { ok: true, symbols: next, removed: list.length !== next.length };
}

module.exports = { getSymbols, getEffective, add, remove, MAX_SYMBOLS };
