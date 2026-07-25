'use strict';

/**
 * Multi-timeframe alignment matrix. Given each timeframe's trend, measure how
 * much they agree with a setup's direction. Pure.
 *
 * @param {Array<{tf:string, trend:'up'|'down'|'range'}>} rows
 * @param {'bullish'|'bearish'} direction
 * @returns {{alignmentPct:number, agree:number, total:number,
 *            strongest:string|null, weakest:string|null, rows:Array}}
 */
const TF_ORDER = ['Min5', 'Min15', 'Min30', 'Min60', 'Hour4', 'Day1'];

function alignmentMatrix(rows, direction) {
  const clean = rows.filter((r) => r && r.trend);
  const want = direction === 'bearish' ? 'down' : 'up';
  const total = clean.length;
  const agreeRows = clean.filter((r) => r.trend === want);
  const disagreeRows = clean.filter((r) => r.trend !== 'range' && r.trend !== want);
  const alignmentPct = total ? Math.round((agreeRows.length / total) * 100) : 0;

  const byTf = (arr) => arr.slice().sort((a, b) => TF_ORDER.indexOf(a.tf) - TF_ORDER.indexOf(b.tf));
  const agreeing = byTf(agreeRows);
  const disagreeing = byTf(disagreeRows);

  return {
    alignmentPct,
    agree: agreeRows.length,
    total,
    strongest: agreeing.length ? agreeing[agreeing.length - 1].tf : null, // highest TF that agrees
    weakest: disagreeing.length ? disagreeing[0].tf : null,                // lowest TF that fights it
    rows: byTf(clean),
  };
}

module.exports = { alignmentMatrix, TF_ORDER };
