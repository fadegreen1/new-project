'use strict';

const { computePositionSize } = require('../lib/positionSizer');
const { computeLiquidation } = require('../lib/liquidation');
const { computeSafety } = require('../lib/safety');
const { getTierTable, selectMmr } = require('./tierService');
const { toApiSymbol, toDisplaySymbol } = require('../lib/symbol');

const MARK_PRICE_WARNING =
  'Liquidation triggers on MARK price, not last price. MEXC uses the mark ' +
  'price (an index-anchored fair price) to trigger liquidations, so a brief ' +
  'last-price wick beyond this level may or may not liquidate — plan around mark.';

/**
 * Run modules 1-3 for one set of inputs.
 *
 * The position sizer (module 1) NEVER depends on MEXC or the margin mode, so
 * it always returns. Liquidation + safety (modules 2-3) require a maintenance
 * margin rate and only apply to isolated USDT-M contracts.
 *
 * @param {object} input
 * @param {number} input.balance
 * @param {number} input.riskPct
 * @param {number} input.entry
 * @param {number} input.stop
 * @param {number} input.leverage
 * @param {'long'|'short'} input.side
 * @param {string} input.symbol
 * @param {'isolated'|'cross'} [input.marginMode]
 * @param {number|null} [input.mmrOverride]  manual MMR fraction (estimate only)
 */
async function evaluate(input) {
  const marginMode = (input.marginMode || 'isolated').toLowerCase();
  const symbol = toApiSymbol(input.symbol);
  const symDisp = toDisplaySymbol(symbol);

  // --- Module 1: always computed. Throws on validation error. ---
  const sizer = computePositionSize({
    balance: input.balance,
    riskPct: input.riskPct,
    entry: input.entry,
    stop: input.stop,
    leverage: input.leverage,
    side: input.side,
  });

  const result = {
    input: {
      balance: input.balance,
      riskPct: input.riskPct,
      entry: input.entry,
      stop: input.stop,
      leverage: input.leverage,
      side: input.side,
      symbol,
      marginMode,
    },
    sizer,
    liquidation: emptyLiq(),
    safety: emptySafety(),
    notes: { marginMode, markPriceWarning: MARK_PRICE_WARNING },
  };

  // --- Cross margin: reject liq/safety with an explanation. Sizer stands. ---
  if (marginMode === 'cross') {
    result.liquidation.status = 'cross-unsupported';
    result.liquidation.message =
      'Cross margin is not supported for liquidation estimation. Under cross ' +
      'margin the entire wallet balance (and other open positions) backs this ' +
      'position, so the isolated closed-form liquidation price does not hold. ' +
      'Switch the position to isolated margin to get a liquidation estimate.';
    result.safety.message = result.liquidation.message;
    return result;
  }

  // --- Resolve MMR: live/cached tier table, else manual override, else fail. ---
  let mmr = null;
  let mmrSource = null;
  let estimate = false;
  let tierInfo = null;
  let tierStatus = null;
  let tierAgeMs = null;

  try {
    const t = await getTierTable(symbol);
    const sel = selectMmr(t.table, sizer.notional, input.entry);
    mmr = sel.mmr;
    tierInfo = {
      level: sel.level,
      maxNotional: sel.maxNotional,
      beyondMaxTier: sel.beyondMaxTier,
      tiered: sel.tiered,
    };
    tierStatus = t.status; // live | cached-fresh | stale
    tierAgeMs = t.ageMs;
    mmrSource =
      t.status === 'live' ? 'mexc-live' : t.status === 'stale' ? 'mexc-stale' : 'mexc-cached';
  } catch (err) {
    // Live + cache both unavailable. Only a manual override can proceed now,
    // and only as a clearly-marked ESTIMATE with the verdict suppressed.
    const override = normalizeOverride(input.mmrOverride);
    if (override != null) {
      mmr = override;
      mmrSource = 'manual-override';
      estimate = true;
    } else {
      result.liquidation.status = 'mmr-unavailable';
      result.liquidation.message =
        `Could not obtain a maintenance margin rate for ${symDisp}: ${err.message}. ` +
        'Liquidation and the safety ratio are withheld rather than guessed. You ' +
        'may supply a manual MMR to get a clearly-labelled ESTIMATE.';
      result.safety.message = result.liquidation.message;
      return result;
    }
  }

  // --- Module 2: liquidation price ---
  const rawLiq = computeLiquidation({
    entry: input.entry,
    leverage: input.leverage,
    side: input.side,
    mmr,
  });

  // --- Module 3: safety ratio (buffered, conservative) ---
  const safety = computeSafety({
    entry: input.entry,
    stop: input.stop,
    liq: rawLiq,
    side: input.side,
  });

  result.liquidation = {
    available: true,
    status: 'ok',
    estimate,
    price: rawLiq,
    bufferedPrice: safety.bufferedLiq,
    mmr,
    mmrSource,
    tier: tierInfo,
    tierStatus,
    tierAgeMs,
    message: estimate
      ? 'ESTIMATE — MMR was entered manually and is NOT from MEXC. Treat with caution.'
      : tierStatus === 'stale'
        ? `Using cached MEXC tier data (live fetch failed). Data age: ${humanAge(tierAgeMs)}.`
        : null,
  };

  result.safety = {
    available: true,
    ratio: safety.ratio,
    // Verdict is fully suppressed for manual estimates — never green, never a
    // confident safe/unsafe call on a guessed MMR.
    safe: estimate ? null : safety.safe,
    verdictSuppressed: estimate,
    threshold: safety.threshold,
    buffer: safety.buffer,
    message: estimate
      ? 'Safe/unsafe verdict suppressed because the MMR is a manual estimate, not MEXC data.'
      : null,
  };

  return result;
}

function normalizeOverride(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (!(n > 0 && n < 1)) return null; // must be a fraction like 0.004
  return n;
}

function humanAge(ms) {
  if (ms == null) return 'unknown';
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function emptyLiq() {
  return {
    available: false,
    status: 'pending',
    estimate: false,
    price: null,
    bufferedPrice: null,
    mmr: null,
    mmrSource: null,
    tier: null,
    tierStatus: null,
    tierAgeMs: null,
    message: null,
  };
}

function emptySafety() {
  return {
    available: false,
    ratio: null,
    safe: null,
    verdictSuppressed: false,
    threshold: 3,
    buffer: 0.005,
    message: null,
  };
}

module.exports = { evaluate, MARK_PRICE_WARNING };
