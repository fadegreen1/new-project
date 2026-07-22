'use strict';

/**
 * Module 2 — Liquidation Calculator.
 *
 * Isolated margin, USDT-M linear contracts ONLY. Cross margin is rejected by
 * the caller because this closed-form does not hold under cross (where the
 * whole wallet backs the position and liquidation depends on unrelated
 * positions and total equity).
 *
 *   long  liq = entry * (1 - 1/L) / (1 - MMR)
 *   short liq = entry * (1 + 1/L) / (1 + MMR)
 *
 * MMR (maintenance margin rate) is TIERED by notional and must be supplied by
 * the caller from a live MEXC tier table — it is never hardcoded here.
 *
 * NOTE: liquidation triggers on MARK price, not last price. This module only
 * computes the price level; surfacing the mark-price caveat is the UI's job.
 *
 * @param {object} p
 * @param {number} p.entry      Entry price.
 * @param {number} p.leverage   Leverage (>= 1).
 * @param {'long'|'short'} p.side
 * @param {number} p.mmr        Maintenance margin rate as a fraction (e.g. 0.004).
 * @returns {number} liquidation price
 */
function computeLiquidation({ entry, leverage, side, mmr }) {
  if (!(entry > 0)) throw vErr('entry must be a positive number');
  if (!(leverage >= 1)) throw vErr('leverage must be >= 1');
  if (side !== 'long' && side !== 'short') throw vErr("side must be 'long' or 'short'");
  if (!(mmr >= 0 && mmr < 1)) throw vErr('mmr must be a fraction in [0, 1)');

  const L = leverage;
  if (side === 'long') {
    return (entry * (1 - 1 / L)) / (1 - mmr);
  }
  return (entry * (1 + 1 / L)) / (1 + mmr);
}

function vErr(msg) {
  const err = new Error(msg);
  err.code = 'VALIDATION';
  return err;
}

module.exports = { computeLiquidation };
