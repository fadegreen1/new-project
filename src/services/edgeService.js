'use strict';

const { runBacktest } = require('./backtestService');
const { isDbReady } = require('../config/db');
const BacktestCache = require('../models/BacktestCache');

const TTL_MS = Number(process.env.EDGE_TTL_MS) || 12 * 60 * 60 * 1000; // 12h
const MIN_SAMPLE = Number(process.env.ALERT_MIN_SAMPLE) || 10;
const MIN_EXPECTANCY = Number(process.env.ALERT_MIN_EXPECTANCY) || 0;

const mem = new Map(); // `${sym}|${interval}` -> { summary, computedAt }

/**
 * Turn a backtest summary into an edge verdict. Pure and unit-tested.
 *   positive  — enough trades and expectancy at/above threshold
 *   negative  — enough trades but expectancy below threshold (gate these out)
 *   unproven  — too few trades to judge (show, but labelled)
 */
function classifyEdge(summary, { minSample = MIN_SAMPLE, minExpectancy = MIN_EXPECTANCY } = {}) {
  const count = summary && summary.count != null ? summary.count : 0;
  const avgR = summary ? summary.avgR : null;
  const winRate = summary ? summary.winRate : null;
  if (count < minSample || avgR == null) return { verdict: 'unproven', count, avgR, winRate };
  return { verdict: avgR >= minExpectancy ? 'positive' : 'negative', count, avgR, winRate };
}

/**
 * Historical edge for a symbol+interval, backtest-cached.
 * @param {object} [opts]
 * @param {boolean} [opts.compute=true] when false, only read cache (never run a
 *        backtest) — used to keep interactive scans non-blocking.
 * @returns {Promise<{verdict:string, count:number, avgR:number|null, winRate:number|null, cached:boolean}>}
 */
async function getEdge(symbol, interval, { compute = true } = {}) {
  const key = `${symbol}|${interval}`;
  const cached = await readCache(symbol, interval, key);
  if (cached && Date.now() - new Date(cached.computedAt).getTime() < TTL_MS) {
    return { ...classifyEdge(cached.summary), cached: true };
  }
  if (!compute) {
    // Cache-only: return stale cache if we have it, else 'unproven' (no backtest).
    return cached ? { ...classifyEdge(cached.summary), cached: true, stale: true } : { verdict: 'unproven', count: 0, avgR: null, winRate: null, pending: true };
  }
  try {
    const bt = await runBacktest(symbol, { interval });
    await writeCache(symbol, interval, key, bt.summary);
    return { ...classifyEdge(bt.summary), cached: false };
  } catch (err) {
    if (cached) return { ...classifyEdge(cached.summary), cached: true, stale: true };
    return { verdict: 'unknown', count: 0, avgR: null, winRate: null, error: err.message };
  }
}

async function readCache(symbol, interval, key) {
  if (isDbReady()) {
    try {
      const doc = await BacktestCache.findOne({ symbol, interval }).lean();
      if (doc) return { summary: doc.summary, computedAt: doc.computedAt };
    } catch { /* fall through */ }
  }
  return mem.get(key) || null;
}

async function writeCache(symbol, interval, key, summary) {
  const rec = { summary, computedAt: new Date() };
  mem.set(key, rec);
  if (isDbReady()) {
    try {
      await BacktestCache.findOneAndUpdate({ symbol, interval }, { summary, computedAt: rec.computedAt }, { upsert: true });
    } catch { /* best-effort */ }
  }
}

module.exports = { getEdge, classifyEdge, TTL_MS };
