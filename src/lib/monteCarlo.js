'use strict';

/**
 * Monte-Carlo validation from a backtest's actual per-trade R-multiples.
 * Resamples the trades (with replacement) many times to estimate the range of
 * outcomes: expectancy confidence band, worst drawdown, and robustness (how
 * often the strategy ends positive). Pure; deterministic with an injected RNG.
 *
 * @param {number[]} rs   per-trade R-multiples
 * @param {object} [opts] sims, rng
 * @returns {{expectancyMean:number, expectancyP5:number, expectancyP95:number,
 *            worstDrawdownR:number, robustnessPct:number, sims:number}|null}
 */
function monteCarloFromTrades(rs, { sims = 2000, rng = Math.random } = {}) {
  if (!Array.isArray(rs) || rs.length < 5) return null;
  const n = rs.length;
  const totals = [];
  let worstDD = 0;
  let positive = 0;

  for (let s = 0; s < sims; s++) {
    let equity = 0;
    let peak = 0;
    let maxDD = 0;
    for (let i = 0; i < n; i++) {
      equity += rs[Math.floor(rng() * n)];
      if (equity > peak) peak = equity;
      const dd = peak - equity;
      if (dd > maxDD) maxDD = dd;
    }
    totals.push(equity);
    if (equity > 0) positive++;
    if (maxDD > worstDD) worstDD = maxDD;
  }

  totals.sort((a, b) => a - b);
  const pct = (p) => totals[Math.floor(p * (totals.length - 1))];
  const meanTotal = totals.reduce((s, x) => s + x, 0) / totals.length;

  return {
    expectancyMean: round(meanTotal / n, 3),
    expectancyP5: round(pct(0.05) / n, 3),
    expectancyP95: round(pct(0.95) / n, 3),
    worstDrawdownR: round(worstDD, 2),
    robustnessPct: round((positive / sims) * 100, 1),
    sims,
  };
}

function round(n, dp) { const f = Math.pow(10, dp); return Math.round(n * f) / f; }

module.exports = { monteCarloFromTrades };
