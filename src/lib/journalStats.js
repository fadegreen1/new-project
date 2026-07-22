'use strict';

/**
 * Module 4 — review aggregation over journal entries.
 *
 * Only CLOSED trades (a numeric pnl) count toward performance stats; open
 * trades (pnl == null) are excluded. A win is pnl > 0, a loss is pnl < 0.
 * Scratches (pnl === 0) count as neither win nor loss but are included in the
 * trade count.
 *
 *   winRate    = wins / decided        (decided = wins + losses)
 *   avgWin     = mean(pnl | pnl > 0)
 *   avgLoss    = mean(|pnl| | pnl < 0) (reported as a positive magnitude)
 *   expectancy = winRate*avgWin - lossRate*avgLoss   (per-trade, quote ccy)
 *
 * The by-convictionSource breakdown is the whole point: it exposes whether
 * "borrowed" or "social" ideas underperform the trader's own.
 */
function computeReview(entries) {
  const closed = entries.filter((e) => e.pnl != null && Number.isFinite(Number(e.pnl)));
  const overall = summarize(closed);

  const bySource = {};
  for (const source of ['own', 'borrowed', 'social']) {
    bySource[source] = summarize(closed.filter((e) => e.convictionSource === source));
  }

  return {
    totalEntries: entries.length,
    closedTrades: closed.length,
    openTrades: entries.length - closed.length,
    overall,
    byConvictionSource: bySource,
  };
}

function summarize(trades) {
  const wins = trades.filter((t) => Number(t.pnl) > 0);
  const losses = trades.filter((t) => Number(t.pnl) < 0);
  const scratches = trades.filter((t) => Number(t.pnl) === 0);
  const decided = wins.length + losses.length;

  const avgWin = wins.length ? mean(wins.map((t) => Number(t.pnl))) : 0;
  const avgLoss = losses.length ? mean(losses.map((t) => Math.abs(Number(t.pnl)))) : 0;
  const winRate = decided ? wins.length / decided : null;
  const lossRate = winRate == null ? null : 1 - winRate;
  const expectancy = winRate == null ? null : winRate * avgWin - lossRate * avgLoss;

  return {
    count: trades.length,
    wins: wins.length,
    losses: losses.length,
    scratches: scratches.length,
    winRate, // fraction in [0,1] or null if no decided trades
    avgWin,
    avgLoss, // positive magnitude
    expectancy,
    totalPnl: trades.reduce((s, t) => s + Number(t.pnl), 0),
  };
}

function mean(arr) {
  return arr.reduce((s, x) => s + x, 0) / arr.length;
}

module.exports = { computeReview };
