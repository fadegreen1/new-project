'use strict';

const { isDbReady } = require('../config/db');
const OiSnapshot = require('../models/OiSnapshot');

// In-memory fallback so OI-change still works within a process when Mongo is down.
const mem = new Map();

/**
 * Record the latest open interest and return the % change vs the previous
 * snapshot (or null if there's no prior reading yet).
 */
async function recordAndDelta(symbol, oi) {
  if (oi == null || !Number.isFinite(oi) || oi <= 0) return null;
  const sym = String(symbol).toUpperCase();

  let prev = null;
  if (isDbReady()) {
    try {
      const doc = await OiSnapshot.findOne({ symbol: sym }).lean();
      if (doc) prev = doc.oi;
    } catch { /* fall through to memory */ }
  }
  if (prev == null && mem.has(sym)) prev = mem.get(sym);

  const delta = prev != null && prev > 0 ? ((oi - prev) / prev) * 100 : null;

  mem.set(sym, oi);
  if (isDbReady()) {
    try {
      await OiSnapshot.findOneAndUpdate({ symbol: sym }, { oi, at: new Date() }, { upsert: true });
    } catch { /* best-effort */ }
  }
  return delta != null ? Math.round(delta * 100) / 100 : null;
}

module.exports = { recordAndDelta };
