'use strict';

/**
 * Symbol formatting. MEXC's API uses an underscore (BTC_USDT); users prefer a
 * slash (BTC/USDT). The invariant across the codebase:
 *   - internal / API / storage keys use the API form (underscore)
 *   - anything shown to a user uses the display form (slash)
 * Inputs are normalised to the API form at every boundary so users may type
 * either.
 */

function toApiSymbol(s) {
  return String(s == null ? '' : s).trim().toUpperCase().replace(/\//g, '_');
}

function toDisplaySymbol(s) {
  return String(s == null ? '' : s).toUpperCase().replace(/_/g, '/');
}

module.exports = { toApiSymbol, toDisplaySymbol };
