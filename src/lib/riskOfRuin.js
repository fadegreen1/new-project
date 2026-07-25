'use strict';

/**
 * Risk of ruin via Monte Carlo. Simulates many sequences of trades, each risking
 * a fixed fraction of *current* equity, and measures how often a run draws down
 * past the "ruin" threshold. Also reports the average and worst max-drawdown, and
 * a suggested safer risk %.
 *
 * This is honest and probabilistic — not a guarantee. Inputs come from real
 * journal/backtest stats (win rate + payoff ratio).
 *
 * @param {object} p
 * @param {number} p.winRate       0..1
 * @param {number} [p.payoffRatio] avg win / avg loss (R); default 1
 * @param {number} [p.riskFraction] fraction of equity risked per trade (0.01 = 1%)
 * @param {number} [p.trades]      trades per simulated run
 * @param {number} [p.sims]        number of simulations
 * @param {number} [p.ruinDrawdown] drawdown that counts as ruin (0.5 = -50%)
 * @param {function} [p.rng]       injectable RNG for deterministic tests
 */
function riskOfRuin({ winRate, payoffRatio = 1, riskFraction = 0.01, trades = 200, sims = 2000, ruinDrawdown = 0.5, rng = Math.random }) {
  if (!(winRate >= 0 && winRate <= 1) || !(riskFraction > 0)) return null;
  let ruined = 0;
  let ddSum = 0;
  let worst = 0;
  for (let s = 0; s < sims; s++) {
    let eq = 1;
    let peak = 1;
    let maxDD = 0;
    for (let i = 0; i < trades; i++) {
      eq *= rng() < winRate ? 1 + riskFraction * payoffRatio : 1 - riskFraction;
      if (eq > peak) peak = eq;
      const dd = (peak - eq) / peak;
      if (dd > maxDD) maxDD = dd;
    }
    if (maxDD >= ruinDrawdown) ruined++;
    ddSum += maxDD;
    if (maxDD > worst) worst = maxDD;
  }
  return {
    riskOfRuinPct: round((ruined / sims) * 100, 1),
    avgMaxDrawdownPct: round((ddSum / sims) * 100, 1),
    worstDrawdownPct: round(worst * 100, 1),
  };
}

/**
 * Suggest the largest risk % whose risk-of-ruin stays under a target (e.g. 5%).
 * Scans a few common risk levels downward.
 */
function suggestRisk({ winRate, payoffRatio = 1, targetRuinPct = 5, ...rest }) {
  const levels = [0.03, 0.02, 0.015, 0.01, 0.0075, 0.005, 0.0025];
  for (const r of levels) {
    const ror = riskOfRuin({ winRate, payoffRatio, riskFraction: r, sims: 800, ...rest });
    if (ror && ror.riskOfRuinPct <= targetRuinPct) return round(r * 100, 2);
  }
  return 0.25; // even 0.25% still risky -> return the floor
}

function round(n, dp) { const f = Math.pow(10, dp); return Math.round(n * f) / f; }

module.exports = { riskOfRuin, suggestRisk };
