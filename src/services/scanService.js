'use strict';

const { fetchKlines, fetchFundingRate, fetchTicker } = require('../lib/mexcClient');
const { analyzeSetup, computeRegime } = require('../lib/setup');
const { positioningAdjust } = require('../lib/positioning');
const { higherTimeframe, marketFilterAdjust, htfAdjust } = require('../lib/context');
const { classifyRegime } = require('../lib/marketRegime');
const { fakeoutProbability } = require('../lib/fakeout');
const { computeVolumeProfile } = require('../lib/volumeProfile');
const { detectFVGs } = require('../lib/fvg');
const { currentSession } = require('../lib/session');
const { forecastVolatility } = require('../lib/volatilityForecast');
const { returnsCorrelation } = require('../lib/correlation');
const { blendConfidence, gradeFor, deriveFactors } = require('../lib/confidence');
const { entryZone, takeProfits, expiresInMin } = require('../lib/tradePlan');
const { explainSetup } = require('../lib/explain');
const { getEdge } = require('./edgeService');
const oiService = require('./oiService');

// Feature flag: the confidence/quality layer. On by default; set to 'false' to
// return to the plain scored scan (fully backward-compatible).
const CONFIDENCE_ENGINE = process.env.CONFIDENCE_ENGINE !== 'false';

const DEFAULT_WATCHLIST = ['BTC_USDT', 'ETH_USDT', 'SOL_USDT', 'XRP_USDT', 'DOGE_USDT'];

/**
 * The BTC trend for a timeframe — the market filter alts are judged against.
 * Best-effort; returns null regime if BTC can't be fetched.
 */
async function getMarketContext(interval) {
  try {
    const btc = await fetchKlines('BTC_USDT', { interval, limit: 200 });
    return { btcRegime: computeRegime(btc), btcCloses: btc.close };
  } catch {
    return { btcRegime: null, btcCloses: null };
  }
}

/**
 * Scan a single symbol: candles -> scored setup, then adjusted by derivatives
 * positioning (funding + OI), the BTC market filter, and higher-timeframe
 * confirmation. Read-only; every context fetch is best-effort.
 */
async function scanSymbol(symbol, opts = {}) {
  const { interval = 'Min15', enabled, market } = opts;
  const candles = await fetchKlines(symbol, { interval, limit: 200 });
  const analysis = analyzeSetup(candles, enabled ? { enabled } : undefined);
  const sym = candles.symbol;

  const htfInterval = higherTimeframe(interval);
  const [funding, ticker, htfCandles] = await Promise.all([
    fetchFundingRate(sym).catch(() => null),
    fetchTicker(sym).catch(() => null),
    htfInterval ? fetchKlines(sym, { interval: htfInterval, limit: 200 }).catch(() => null) : Promise.resolve(null),
  ]);

  // Positioning (funding + OI)
  const fundingRate = funding ? funding.fundingRate : null;
  const pos = positioningAdjust({ fundingRate, direction: analysis.direction });
  const openInterest = ticker ? ticker.openInterest : null;
  const oiChangePct = await oiService.recordAndDelta(sym, openInterest).catch(() => null);

  // Market filter (don't fight BTC) + higher-timeframe confirmation
  const btcRegime = market ? market.btcRegime : null;
  const mkt = marketFilterAdjust({ symbol: sym, direction: analysis.direction, btcRegime });
  const htfRegime = htfCandles ? computeRegime(htfCandles) : null;
  const htf = htfAdjust({ direction: analysis.direction, htfRegime });

  const score = Math.max(0, Math.min(100, Math.round(analysis.score + pos.adjust + mkt.adjust + htf.adjust)));

  const reasons = analysis.reasons.slice();
  if (pos.note) reasons.push('Positioning: ' + pos.note);
  if (mkt.note) reasons.push('Market: ' + mkt.note);
  if (htf.note) reasons.push(htf.note);

  const positioning = {
    fundingRate, fundingState: pos.funding.state, fundingLevel: pos.funding.level,
    note: pos.note, squeezeRisk: pos.squeezeRisk, scoreAdjust: pos.adjust,
    openInterest, oiChangePct,
  };
  const context = {
    btcRegime,
    marketNote: mkt.note,
    htfInterval,
    htfRegime,
    htfNote: htf.note,
    htfAligned: htf.adjust > 0,
    fightingMarket: mkt.adjust < 0,
  };

  const base = { symbol: sym, interval, ...analysis, score, positioning, context, reasons };
  if (!CONFIDENCE_ENGINE || opts.confidence === false) return base;

  // --- Confidence / quality layer ---
  const edgeMode = opts.edgeMode || 'cache'; // 'cache' keeps interactive scans fast
  let edge = null;
  if (edgeMode !== 'off') edge = await getEdge(sym, interval, { compute: edgeMode === 'full' }).catch(() => null);

  const regimeDetail = classifyRegime(candles);
  const fakeout = fakeoutProbability(candles, { direction: analysis.direction });

  // Market structure (all pure, on already-fetched candles)
  const volumeProfile = computeVolumeProfile(candles);
  const fvg = detectFVGs(candles);
  const session = currentSession();
  const volForecast = forecastVolatility(candles, interval);
  // BTC correlation — free (reuses the BTC candles the scan already fetched).
  const isBtc = /^(1000)?BTC_/.test(sym);
  const correlationBtc = !isBtc && market && market.btcCloses ? returnsCorrelation(candles.close, market.btcCloses) : null;
  const structure = { volumeProfile, fvg, session, volForecast, correlationBtc };

  const factors = deriveFactors({
    direction: analysis.direction,
    withTrend: analysis.withTrend,
    counterTrend: analysis.counterTrend,
    volumeConfirmed: analysis.volumeConfirmed,
    context: base.context,
    positioning,
    edge,
    regime: regimeDetail,
    fakeout,
    structure,
  });
  const { confidence, contributions } = blendConfidence(factors);
  const grade = gradeFor(confidence, edge ? edge.verdict : 'unproven');
  const plan = analysis.direction !== 'neutral'
    ? { entry: entryZone(analysis.lastPrice, analysis.atr, analysis.direction), takeProfits: takeProfits(analysis.lastPrice, analysis.atr, analysis.direction, confidence) }
    : null;

  const enriched = { ...base, edge, confidence, contributions, grade, regimeDetail, fakeout, structure, plan, expiresInMin: expiresInMin(interval) };
  enriched.explanation = explainSetup(enriched);
  return enriched;
}

/**
 * Scan a watchlist. Each symbol is independent — one failure never sinks the
 * batch; failed symbols are reported with their error.
 * @returns {Promise<{scannedAt:string, interval:string, results:object[], errors:object[]}>}
 */
async function scanWatchlist(symbols, opts = {}) {
  const list = (Array.isArray(symbols) && symbols.length ? symbols : DEFAULT_WATCHLIST)
    .map((s) => String(s).trim().toUpperCase())
    .filter(Boolean);

  const market = await getMarketContext(opts.interval || 'Min15');
  const settled = await Promise.allSettled(list.map((s) => scanSymbol(s, { ...opts, market })));
  const results = [];
  const errors = [];
  settled.forEach((r, idx) => {
    if (r.status === 'fulfilled') results.push(r.value);
    else errors.push({ symbol: list[idx], error: r.reason && r.reason.message });
  });

  // Highest-scoring setups first, so the best opportunities surface at the top.
  results.sort((a, b) => b.score - a.score);
  return { scannedAt: new Date().toISOString(), interval: opts.interval || 'Min15', results, errors };
}

module.exports = { scanSymbol, scanWatchlist, DEFAULT_WATCHLIST };
