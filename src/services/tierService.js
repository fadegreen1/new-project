'use strict';

const { fetchContractDetail, buildTierTable, selectMmr } = require('../lib/mexcClient');
const { isDbReady } = require('../config/db');
const TierTable = require('../models/TierTable');

const TTL_MS = Number(process.env.MEXC_TIER_TTL_MS) || 60 * 60 * 1000;

// In-memory fallback used when Mongo is unavailable, so the cache still works
// (within the process lifetime) in a DB-less dev setup.
const memCache = new Map(); // symbol -> table object

/**
 * Get a maintenance-margin tier table for a symbol, with layered fallback:
 *
 *   1. Fresh cache (< TTL)     -> return it, status 'cached-fresh'
 *   2. Live MEXC fetch         -> cache + return, status 'live'
 *   3. Live fails, stale cache -> return it labelled, status 'stale'
 *   4. Nothing usable          -> throw MEXC_UNAVAILABLE (fail loudly)
 *
 * @returns {Promise<{table:object, status:string, ageMs:number|null,
 *                    fetchError:string|null, fromDb:boolean}>}
 */
async function getTierTable(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) throw vErr('symbol is required');

  const cached = await readCache(sym);
  if (cached) {
    const ageMs = Date.now() - new Date(cached.table.fetchedAt).getTime();
    if (ageMs < TTL_MS) {
      return { table: cached.table, status: 'cached-fresh', ageMs, fetchError: null, fromDb: cached.fromDb };
    }
  }

  // Attempt a live refresh.
  try {
    const detail = await fetchContractDetail(sym);
    const table = buildTierTable(detail);
    await writeCache(table);
    return { table, status: 'live', ageMs: 0, fetchError: null, fromDb: false };
  } catch (err) {
    // Live failed. Offer stale cache if we have any, clearly labelled.
    if (cached) {
      const ageMs = Date.now() - new Date(cached.table.fetchedAt).getTime();
      return {
        table: cached.table,
        status: 'stale',
        ageMs,
        fetchError: err.message,
        fromDb: cached.fromDb,
      };
    }
    // Nothing real to serve. Fail loudly — never fabricate an MMR.
    const e = new Error(
      `Live MEXC tier data unavailable for ${sym} and no cached table exists: ${err.message}`
    );
    e.code = 'MEXC_UNAVAILABLE';
    throw e;
  }
}

async function readCache(sym) {
  if (isDbReady()) {
    const doc = await TierTable.findOne({ symbol: sym }).lean();
    if (doc) return { table: fromDoc(doc), fromDb: true };
  }
  const mem = memCache.get(sym);
  if (mem) return { table: mem, fromDb: false };
  return null;
}

async function writeCache(table) {
  memCache.set(table.symbol, table);
  if (isDbReady()) {
    try {
      await TierTable.findOneAndUpdate({ symbol: table.symbol }, toDoc(table), {
        upsert: true,
        new: true,
      });
    } catch (e) {
      // Cache write failures must never break a calculation.
      console.warn(`[tierService] cache write failed for ${table.symbol}: ${e.message}`);
    }
  }
}

// Mongo cannot store Infinity; an open-ended top tier persists maxVol as null.
function toDoc(table) {
  return {
    symbol: table.symbol,
    contractSize: table.contractSize,
    tiered: table.tiered,
    source: table.source,
    fetchedAt: table.fetchedAt,
    tiers: table.tiers.map((t) => ({
      level: t.level,
      maxVol: t.maxVol === Infinity ? null : t.maxVol,
      mmr: t.mmr,
    })),
  };
}

function fromDoc(doc) {
  return {
    symbol: doc.symbol,
    contractSize: doc.contractSize,
    tiered: doc.tiered,
    source: doc.source,
    fetchedAt: new Date(doc.fetchedAt).toISOString(),
    tiers: (doc.tiers || []).map((t) => ({
      level: t.level,
      maxVol: t.maxVol == null ? Infinity : t.maxVol,
      mmr: t.mmr,
    })),
  };
}

function vErr(msg) {
  const e = new Error(msg);
  e.code = 'VALIDATION';
  return e;
}

module.exports = { getTierTable, selectMmr, TTL_MS };
