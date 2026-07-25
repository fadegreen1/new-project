'use strict';

/**
 * MEXC public contract-detail client — read-only, no authentication.
 *
 * MEXC does not publish a ready-made notional->MMR table. Instead the
 * contract-detail endpoint exposes the parameters from which the tiered
 * maintenance-margin schedule is constructed:
 *
 *   maintenanceMarginRate  base MMR (risk level 1)
 *   riskBaseVol            volume (in CONTRACTS) covered by level 1
 *   riskIncrVol            extra volume added per subsequent level
 *   riskIncrMmr            extra MMR added per subsequent level
 *   riskLevelLimit         number of risk levels
 *   contractSize           base-coin value of one contract
 *
 * We reconstruct the ladder from these fields. Crucially the ladder is keyed
 * by CONTRACT VOLUME, not quote notional, so tier boundaries in notional terms
 * are price-dependent. We therefore cache the price-independent ladder and
 * convert to notional at selection time using the entry price.
 *
 * MMR is never hardcoded. If these fields are absent the caller is told the
 * data is unusable rather than being handed a guessed rate.
 */

const DEFAULT_URL =
  process.env.MEXC_CONTRACT_DETAIL_URL ||
  'https://contract.mexc.com/api/v1/contract/detail';

/**
 * Fetch raw contract detail for one symbol (e.g. "BTC_USDT").
 * @returns {Promise<object>} the symbol's raw detail object
 */
async function fetchContractDetail(symbol, { timeoutMs = 10000, url = DEFAULT_URL } = {}) {
  if (!symbol || typeof symbol !== 'string') {
    throw badReq('symbol is required');
  }
  const sym = symbol.trim().toUpperCase().replace(/\//g, "_");
  const target = `${url}?symbol=${encodeURIComponent(sym)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(target, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'mexc-risk-toolkit/read-only' },
    });
  } catch (e) {
    throw upstream(`could not reach MEXC contract-detail endpoint: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw upstream(`MEXC responded ${res.status} ${res.statusText}`);
  }

  let body;
  try {
    body = await res.json();
  } catch {
    throw upstream('MEXC response was not valid JSON');
  }

  if (body && body.success === false) {
    throw upstream(`MEXC reported failure: ${body.message || body.code || 'unknown'}`);
  }

  // The endpoint returns `data` as an object for a single symbol, or an array.
  let data = body && body.data;
  if (Array.isArray(data)) {
    data = data.find((d) => d && String(d.symbol).toUpperCase() === sym);
  }
  if (!data) {
    throw upstream(`MEXC returned no contract detail for ${sym}`);
  }
  return data;
}

/**
 * Build a price-independent maintenance-margin ladder from raw contract detail.
 * @returns {{symbol:string, contractSize:number, tiered:boolean,
 *            tiers:Array<{level:number, maxVol:number, mmr:number}>,
 *            source:string, fetchedAt:string}}
 */
/**
 * Fetch the live ticker for a symbol (public, no auth).
 * Endpoint: GET /api/v1/contract/ticker?symbol=BTC_USDT
 * @returns {Promise<{symbol:string, lastPrice:number|null, markPrice:number|null,
 *                    indexPrice:number|null}>}
 */
async function fetchTicker(symbol, { timeoutMs = 8000 } = {}) {
  if (!symbol || typeof symbol !== 'string') throw badReq('symbol is required');
  const sym = symbol.trim().toUpperCase().replace(/\//g, "_");
  const base = (DEFAULT_URL.split('/api/')[0]) || 'https://contract.mexc.com';
  const target = `${base}/api/v1/contract/ticker?symbol=${encodeURIComponent(sym)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(target, { signal: controller.signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    throw upstream(`could not reach MEXC ticker endpoint: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw upstream(`MEXC ticker responded ${res.status}`);
  let body;
  try { body = await res.json(); } catch { throw upstream('MEXC ticker response was not valid JSON'); }
  if (body && body.success === false) throw upstream(`MEXC ticker failure: ${body.message || body.code}`);

  let data = body && body.data;
  if (Array.isArray(data)) data = data.find((d) => d && String(d.symbol).toUpperCase() === sym);
  if (!data) throw upstream(`MEXC returned no ticker for ${sym}`);

  return {
    symbol: sym,
    lastPrice: num(data.lastPrice),
    markPrice: num(data.fairPrice),   // MEXC calls the mark price "fairPrice"
    indexPrice: num(data.indexPrice),
    openInterest: num(data.holdVol),  // holdVol = open interest (contracts)
  };
}

/**
 * Fetch the current funding rate for a symbol (public, no auth).
 * Endpoint: GET /api/v1/contract/funding_rate/{symbol}
 * Positive funding => longs pay shorts (long-crowded); negative => the reverse.
 * @returns {Promise<{symbol:string, fundingRate:number|null, nextSettleTime:number|null}>}
 */
async function fetchFundingRate(symbol, { timeoutMs = 8000 } = {}) {
  if (!symbol || typeof symbol !== 'string') throw badReq('symbol is required');
  const sym = symbol.trim().toUpperCase().replace(/\//g, "_");
  const base = (DEFAULT_URL.split('/api/')[0]) || 'https://contract.mexc.com';
  const target = `${base}/api/v1/contract/funding_rate/${encodeURIComponent(sym)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(target, { signal: controller.signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    throw upstream(`could not reach MEXC funding endpoint: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw upstream(`MEXC funding responded ${res.status}`);
  let body;
  try { body = await res.json(); } catch { throw upstream('MEXC funding response was not valid JSON'); }
  if (body && body.success === false) throw upstream(`MEXC funding failure: ${body.message || body.code}`);
  const d = body && body.data;
  if (!d) throw upstream(`MEXC returned no funding rate for ${sym}`);
  return { symbol: sym, fundingRate: num(d.fundingRate), nextSettleTime: num(d.nextSettleTime) };
}

/**
 * Fetch candlesticks for a symbol (public, no auth).
 * Endpoint: GET /api/v1/contract/kline/{symbol}?interval=Min15
 * MEXC returns column arrays: { time, open, close, high, low, vol }.
 * @returns {Promise<{symbol:string, interval:string,
 *   open:number[], high:number[], low:number[], close:number[], volume:number[]}>}
 */
async function fetchKlines(symbol, { interval = 'Min15', timeoutMs = 10000, limit } = {}) {
  if (!symbol || typeof symbol !== 'string') throw badReq('symbol is required');
  const sym = symbol.trim().toUpperCase().replace(/\//g, "_");
  const base = (DEFAULT_URL.split('/api/')[0]) || 'https://contract.mexc.com';
  const target = `${base}/api/v1/contract/kline/${encodeURIComponent(sym)}?interval=${encodeURIComponent(interval)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(target, { signal: controller.signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    throw upstream(`could not reach MEXC kline endpoint: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw upstream(`MEXC kline responded ${res.status}`);
  let body;
  try { body = await res.json(); } catch { throw upstream('MEXC kline response was not valid JSON'); }
  if (body && body.success === false) throw upstream(`MEXC kline failure: ${body.message || body.code}`);

  const d = body && body.data;
  if (!d || !Array.isArray(d.close) || d.close.length === 0) {
    throw upstream(`MEXC returned no candles for ${sym} (${interval})`);
  }
  const toNums = (arr) => (Array.isArray(arr) ? arr.map(Number) : []);
  let open = toNums(d.open), high = toNums(d.high), low = toNums(d.low), close = toNums(d.close), volume = toNums(d.vol || d.volume);
  if (limit && close.length > limit) {
    const start = close.length - limit;
    open = open.slice(start); high = high.slice(start); low = low.slice(start); close = close.slice(start); volume = volume.slice(start);
  }
  return { symbol: sym, interval, open, high, low, close, volume };
}

function buildTierTable(detail) {
  const symbol = String(detail.symbol).toUpperCase();
  const baseMmr = num(detail.maintenanceMarginRate);
  const contractSize = num(detail.contractSize);

  if (baseMmr == null || !(baseMmr >= 0 && baseMmr < 1)) {
    throw upstream(`MEXC detail for ${symbol} has no usable maintenanceMarginRate`);
  }
  if (contractSize == null || !(contractSize > 0)) {
    throw upstream(`MEXC detail for ${symbol} has no usable contractSize`);
  }

  const baseVol = num(detail.riskBaseVol);
  const incrVol = num(detail.riskIncrVol);
  const incrMmr = num(detail.riskIncrMmr);
  const levelLimit = num(detail.riskLevelLimit);

  const tiers = [];
  const haveLadder =
    baseVol != null && baseVol > 0 &&
    incrVol != null && incrVol >= 0 &&
    incrMmr != null && incrMmr >= 0 &&
    levelLimit != null && levelLimit >= 1;

  if (haveLadder) {
    for (let i = 1; i <= levelLimit; i++) {
      tiers.push({
        level: i,
        maxVol: baseVol + (i - 1) * incrVol,
        mmr: baseMmr + (i - 1) * incrMmr,
      });
    }
  } else {
    // Only a base rate is available: honest single-tier ladder (base MMR for
    // any size). Marked non-tiered so the UI can say so. Still real data.
    tiers.push({ level: 1, maxVol: Infinity, mmr: baseMmr });
  }

  return {
    symbol,
    contractSize,
    tiered: haveLadder,
    tiers,
    source: 'mexc:contract/detail',
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Select the maintenance margin rate for a given calculated notional.
 * Tier boundaries (in contracts) are converted to notional using `price`.
 *
 * @param {object} table   result of buildTierTable
 * @param {number} notional  calculated position notional (quote, e.g. USDT)
 * @param {number} price     reference price used for the vol->notional map (entry)
 * @returns {{mmr:number, level:number, maxNotional:number|null,
 *            beyondMaxTier:boolean, tiered:boolean}}
 */
function selectMmr(table, notional, price) {
  if (!(notional > 0)) throw badReq('notional must be positive to select a tier');
  if (!(price > 0)) throw badReq('reference price must be positive to select a tier');

  const { contractSize, tiers } = table;
  for (const t of tiers) {
    const maxNotional = t.maxVol === Infinity ? Infinity : t.maxVol * contractSize * price;
    if (notional <= maxNotional) {
      return {
        mmr: t.mmr,
        level: t.level,
        maxNotional: maxNotional === Infinity ? null : maxNotional,
        beyondMaxTier: false,
        tiered: table.tiered,
      };
    }
  }
  // Larger than the top tier: use the highest (most conservative) MMR and flag it.
  const top = tiers[tiers.length - 1];
  const topMaxNotional = top.maxVol === Infinity ? null : top.maxVol * contractSize * price;
  return {
    mmr: top.mmr,
    level: top.level,
    maxNotional: topMaxNotional,
    beyondMaxTier: true,
    tiered: table.tiered,
  };
}

function num(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function badReq(msg) {
  const e = new Error(msg);
  e.code = 'VALIDATION';
  return e;
}
function upstream(msg) {
  const e = new Error(msg);
  e.code = 'MEXC_UNAVAILABLE';
  return e;
}

module.exports = { fetchContractDetail, fetchTicker, fetchFundingRate, fetchKlines, buildTierTable, selectMmr, DEFAULT_URL };
