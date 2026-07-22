'use strict';

/**
 * Module 1 — Position Sizer.
 *
 * The calculation order is deliberate and load-bearing: risk is fixed by the
 * account balance and risk percentage BEFORE leverage is ever considered.
 * Leverage only divides into the required margin — it never changes the
 * position size or the amount of money at risk. This is the whole discipline
 * the tool enforces: you do not "size up" by cranking leverage.
 *
 *   riskAmount   = balance * riskPct
 *   stopDistance = |entry - stop| / entry
 *   notional     = riskAmount / stopDistance
 *   quantity     = notional / entry
 *   margin       = notional / leverage
 *
 * @param {object} p
 * @param {number} p.balance    Account balance (quote currency, e.g. USDT).
 * @param {number} p.riskPct    Risk per trade as a PERCENT (e.g. 1 => 1%).
 * @param {number} p.entry      Entry price.
 * @param {number} p.stop       Stop-loss price.
 * @param {number} p.leverage   Leverage (>= 1).
 * @param {'long'|'short'} p.side
 * @returns {{riskAmount:number, riskFraction:number, stopDistance:number,
 *            notional:number, quantity:number, margin:number}}
 */
function computePositionSize({ balance, riskPct, entry, stop, leverage, side }) {
  validate({ balance, riskPct, entry, stop, leverage, side });

  const riskFraction = riskPct / 100;
  const riskAmount = balance * riskFraction;
  const stopDistance = Math.abs(entry - stop) / entry;
  const notional = riskAmount / stopDistance;
  const quantity = notional / entry;
  const margin = notional / leverage;

  return { riskAmount, riskFraction, stopDistance, notional, quantity, margin };
}

function validate({ balance, riskPct, entry, stop, leverage, side }) {
  const errors = [];
  if (!isPositive(balance)) errors.push('balance must be a positive number');
  if (!(riskPct > 0 && riskPct <= 100)) errors.push('riskPct must be between 0 (exclusive) and 100');
  if (!isPositive(entry)) errors.push('entry must be a positive number');
  if (!isPositive(stop)) errors.push('stop must be a positive number');
  if (isPositive(entry) && isPositive(stop) && entry === stop) {
    errors.push('entry and stop must differ (stop distance cannot be zero)');
  }
  if (!(leverage >= 1)) errors.push('leverage must be >= 1');
  if (side !== 'long' && side !== 'short') errors.push("side must be 'long' or 'short'");

  // A stop-loss must sit on the losing side of the entry, or it isn't a stop.
  // For a long, the stop is below entry; for a short, above. Catching this
  // prevents a silently inverted risk calculation.
  if (isPositive(entry) && isPositive(stop)) {
    if (side === 'long' && stop >= entry) {
      errors.push('for a long, stop must be below entry (a stop above entry is not a stop-loss)');
    }
    if (side === 'short' && stop <= entry) {
      errors.push('for a short, stop must be above entry (a stop below entry is not a stop-loss)');
    }
  }

  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.code = 'VALIDATION';
    err.details = errors;
    throw err;
  }
}

function isPositive(n) {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

module.exports = { computePositionSize };
