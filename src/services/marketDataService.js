'use strict';

/**
 * External market-context data (read-only, free, no keys). Cached in memory to
 * stay light. Currently: the Crypto Fear & Greed Index (alternative.me).
 */

const FG_TTL_MS = 30 * 60 * 1000; // 30 min
let fgCache = null; // { value, classification, ts, fetchedAt }

async function getFearGreed({ timeoutMs = 8000 } = {}) {
  if (fgCache && Date.now() - fgCache.fetchedAt < FG_TTL_MS) return fgCache;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.alternative.me/fng/?limit=1', { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Fear&Greed responded ${res.status}`);
    const body = await res.json();
    const d = body && Array.isArray(body.data) && body.data[0];
    if (!d) throw new Error('no Fear&Greed data');
    fgCache = { value: Number(d.value), classification: d.value_classification, ts: Number(d.timestamp) * 1000, fetchedAt: Date.now() };
    return fgCache;
  } catch (err) {
    if (fgCache) return { ...fgCache, stale: true };
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { getFearGreed };
