'use strict';

/**
 * Module 3 — Safety Check. This is the point of the whole tool.
 *
 *   ratio = |entry - liq| / |entry - stop|
 *
 * The ratio answers: "how much further is liquidation than my stop?" You want
 * liquidation to sit comfortably beyond the stop so an ordinary adverse move
 * that hits your stop does not also blow up the position. If ratio < 3 the
 * liquidation price is too close to the stop.
 *
 * The remedy is ALWAYS to reduce leverage or add margin — NEVER to widen the
 * stop. Widening the stop would push the stop toward liquidation to inflate
 * the ratio while increasing real loss, defeating the purpose.
 *
 * A 0.5% buffer is applied to the liquidation price to account for fees and
 * funding, which make liquidation happen slightly SOONER than the nominal
 * price. The buffer therefore moves liq TOWARD entry (conservative): the
 * safety ratio can only get worse, never flattered.
 *
 * Reminder for the UI: liquidation triggers on MARK price, not last price.
 */

const LIQ_BUFFER = 0.005; // 0.5% for fees + funding
const SAFE_RATIO = 3;

/**
 * @param {object} p
 * @param {number} p.entry
 * @param {number} p.stop
 * @param {number} p.liq   Nominal liquidation price (pre-buffer).
 * @param {'long'|'short'} p.side
 * @returns {{rawLiq:number, bufferedLiq:number, ratio:number,
 *            safe:boolean, threshold:number, buffer:number}}
 */
function computeSafety({ entry, stop, liq, side }) {
  if (!(entry > 0)) throw vErr('entry must be a positive number');
  if (!(stop > 0)) throw vErr('stop must be a positive number');
  if (!(liq > 0)) throw vErr('liq must be a positive number');
  if (side !== 'long' && side !== 'short') throw vErr("side must be 'long' or 'short'");
  if (entry === stop) throw vErr('entry and stop must differ');

  // Conservative buffer: nudge liq toward entry so the ratio never flatters.
  // Long: liq is below entry, so a larger liq is closer to entry.
  // Short: liq is above entry, so a smaller liq is closer to entry.
  const bufferedLiq = side === 'long' ? liq * (1 + LIQ_BUFFER) : liq * (1 - LIQ_BUFFER);

  const ratio = Math.abs(entry - bufferedLiq) / Math.abs(entry - stop);

  return {
    rawLiq: liq,
    bufferedLiq,
    ratio,
    safe: ratio >= SAFE_RATIO,
    threshold: SAFE_RATIO,
    buffer: LIQ_BUFFER,
  };
}

function vErr(msg) {
  const err = new Error(msg);
  err.code = 'VALIDATION';
  return err;
}

module.exports = { computeSafety, LIQ_BUFFER, SAFE_RATIO };
