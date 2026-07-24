'use strict';

/**
 * Market context adjustments: don't fight BTC, and confirm with the higher
 * timeframe. Both are pure and unit-tested; they return a score delta and a
 * human note that fold into the 0-100 setup score.
 */

// Which higher timeframe confirms each scan timeframe.
const HTF_MAP = {
  Min5: 'Min30',
  Min15: 'Hour1',
  Min30: 'Hour4',
  Min60: 'Hour4',
  Hour4: 'Day1',
  Hour8: 'Day1',
  Day1: null,
  Week1: null,
};

function higherTimeframe(interval) {
  return Object.prototype.hasOwnProperty.call(HTF_MAP, interval) ? HTF_MAP[interval] : null;
}

/**
 * BTC market filter. Alts that trade WITH BTC's regime are rewarded; alts
 * fighting it are penalised. BTC itself is exempt. `direction` is the setup's.
 */
function marketFilterAdjust({ symbol, direction, btcRegime }) {
  const none = { adjust: 0, note: null };
  if (!btcRegime || !direction || direction === 'neutral') return none;
  if (/^(1000)?BTC_/.test(String(symbol).toUpperCase())) return none; // don't filter BTC by itself

  if (direction === 'bullish') {
    if (btcRegime === 'downtrend') return { adjust: -10, note: '⚠ BTC in downtrend — fighting the market' };
    if (btcRegime === 'uptrend') return { adjust: 4, note: 'BTC uptrend (with the market)' };
  } else if (direction === 'bearish') {
    if (btcRegime === 'uptrend') return { adjust: -10, note: '⚠ BTC in uptrend — fighting the market' };
    if (btcRegime === 'downtrend') return { adjust: 4, note: 'BTC downtrend (with the market)' };
  }
  return none;
}

/**
 * Higher-timeframe confirmation. A setup aligned with the higher-TF trend is
 * boosted; one against it is penalised.
 */
function htfAdjust({ direction, htfRegime }) {
  const none = { adjust: 0, note: null };
  if (!htfRegime || !direction || direction === 'neutral') return none;

  if (direction === 'bullish') {
    if (htfRegime === 'uptrend') return { adjust: 8, note: 'Higher timeframe aligned (uptrend)' };
    if (htfRegime === 'downtrend') return { adjust: -8, note: '⚠ Higher timeframe against (downtrend)' };
  } else if (direction === 'bearish') {
    if (htfRegime === 'downtrend') return { adjust: 8, note: 'Higher timeframe aligned (downtrend)' };
    if (htfRegime === 'uptrend') return { adjust: -8, note: '⚠ Higher timeframe against (uptrend)' };
  }
  return none;
}

module.exports = { higherTimeframe, marketFilterAdjust, htfAdjust, HTF_MAP };
