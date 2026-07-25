'use strict';

const { analyzeSetup } = require('./setup');
const { monteCarloFromTrades } = require('./monteCarlo');

/**
 * Walk-forward backtest of the technical setup score.
 *
 * HONESTY FIRST — how lookahead bias is avoided: at each decision bar `i`, the
 * setup is computed from a trailing WINDOW ending at `i` only. The outcome is
 * then simulated using bars strictly AFTER `i`. The model never sees the future
 * it is being judged on.
 *
 * Exit is an ATR barrier that mirrors the live "suggested stop": risk = 1.5×ATR;
 * stop at 1×risk against you, target at `rr`×risk in your favour, within
 * `maxHold` bars — otherwise exit at the close (timed out). Results are in
 * R-multiples (1R = the amount risked), so win rate and expectancy are directly
 * comparable to how the calculator sizes risk.
 *
 * SCOPE: this backtests the CANDLE setup score (signals + strength + regime +
 * volume). It does NOT include funding/OI or the BTC/HTF filters — those need
 * historical funding/market data and are layered on live only. Costs are
 * modelled via an optional per-trade `feeR`.
 *
 * @param {{open:number[],high:number[],low:number[],close:number[],volume?:number[]}} candles
 * @param {object} [opts] windowSize, maxHold, rr, minScore, feeR
 */
function backtest(candles, opts = {}) {
  const { high, low, close } = candles;
  const n = close.length;
  const windowSize = opts.windowSize || 150;
  const maxHold = opts.maxHold || 24;
  const rr = opts.rr || 1.5;
  const minScore = opts.minScore != null ? opts.minScore : 0;
  const feeR = opts.feeR || 0;

  if (!Array.isArray(close) || n < windowSize + maxHold + 5) {
    return { ...summarize([]), params: { windowSize, maxHold, rr, minScore, feeR }, note: 'not enough candles for a meaningful backtest' };
  }

  const trades = [];
  let i = windowSize;
  while (i < n - 1) {
    const window = sliceCandles(candles, i - windowSize + 1, i + 1);
    const a = analyzeSetup(window);

    if (a.direction === 'neutral' || a.score < minScore || !a.atr || a.atr <= 0) { i++; continue; }

    const entry = close[i];
    const risk = 1.5 * a.atr;
    const isLong = a.direction === 'bullish';
    const stopPrice = isLong ? entry - risk : entry + risk;
    const targetPrice = isLong ? entry + rr * risk : entry - rr * risk;

    let exitR = null, outcome = null, exitIdx = null;
    const end = Math.min(i + maxHold, n - 1);
    for (let j = i + 1; j <= end; j++) {
      if (isLong) {
        // If both barriers are touched in one bar, assume the stop first (conservative).
        if (low[j] <= stopPrice) { exitR = -1; outcome = 'stop'; exitIdx = j; break; }
        if (high[j] >= targetPrice) { exitR = rr; outcome = 'target'; exitIdx = j; break; }
      } else {
        if (high[j] >= stopPrice) { exitR = -1; outcome = 'stop'; exitIdx = j; break; }
        if (low[j] <= targetPrice) { exitR = rr; outcome = 'target'; exitIdx = j; break; }
      }
    }
    if (exitR == null) {
      exitIdx = end;
      const exitPrice = close[end];
      exitR = isLong ? (exitPrice - entry) / risk : (entry - exitPrice) / risk;
      outcome = 'timeout';
    }
    exitR -= feeR;

    trades.push({
      index: i, direction: a.direction, score: a.score,
      signals: a.signals.map((s) => s.key), R: round2(exitR), outcome, holdBars: exitIdx - i,
    });
    i = exitIdx + 1; // one position at a time — no overlapping trades
  }

  return {
    ...summarize(trades),
    monteCarlo: monteCarloFromTrades(trades.map((t) => t.R)),
    params: { windowSize, maxHold, rr, minScore, feeR },
  };
}

function summarize(trades) {
  const bands = {
    'low (0-44)': trades.filter((t) => t.score < 45),
    'mid (45-69)': trades.filter((t) => t.score >= 45 && t.score < 70),
    'high (70-100)': trades.filter((t) => t.score >= 70),
  };
  const byScoreBand = {};
  for (const [k, ts] of Object.entries(bands)) byScoreBand[k] = agg(ts);

  const keys = new Set();
  trades.forEach((t) => t.signals.forEach((k) => keys.add(k)));
  const bySignal = {};
  for (const k of keys) bySignal[k] = agg(trades.filter((t) => t.signals.includes(k)));

  return { summary: agg(trades), byScoreBand, bySignal, trades };
}

function agg(ts) {
  const count = ts.length;
  const wins = ts.filter((t) => t.R > 0).length;
  const losses = ts.filter((t) => t.R < 0).length;
  const totalR = ts.reduce((s, t) => s + t.R, 0);
  return {
    count,
    wins,
    losses,
    winRate: count ? round2(wins / count) : null,
    avgR: count ? round2(totalR / count) : null, // expectancy per trade, in R
    totalR: round2(totalR),
    avgHoldBars: count ? Math.round(ts.reduce((s, t) => s + t.holdBars, 0) / count) : null,
  };
}

function sliceCandles(c, a, b) {
  return {
    open: c.open.slice(a, b),
    high: c.high.slice(a, b),
    low: c.low.slice(a, b),
    close: c.close.slice(a, b),
    volume: (c.volume || []).slice(a, b),
  };
}

function round2(n) { return Math.round(n * 100) / 100; }

module.exports = { backtest };
