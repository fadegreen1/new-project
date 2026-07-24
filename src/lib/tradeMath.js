'use strict';

/**
 * Realised P&L for a linear USDT-M position, in quote currency (USDT).
 * Leverage does NOT appear here — leverage changes margin and ROI %, never the
 * absolute P&L, which is just price move × size. Fees are not modelled.
 *
 *   long  pnl = (exit - entry) * size
 *   short pnl = (entry - exit) * size
 *
 * `size` is the position quantity in base units (the "quantity" the sizer
 * outputs). Returns null if inputs are insufficient.
 *
 * @param {{entry:number, exit:number, size:number, side:'long'|'short'}} p
 * @returns {number|null}
 */
function estimatePnl({ entry, exit, size, side }) {
  if (![entry, exit, size].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  if (side !== 'long' && side !== 'short') return null;
  return side === 'long' ? (exit - entry) * size : (entry - exit) * size;
}

module.exports = { estimatePnl };
