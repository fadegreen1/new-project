'use strict';

const { toDisplaySymbol } = require('./symbol');

/**
 * Natural-language explanation of a setup, assembled from the factors that are
 * actually present. Reads like a sentence, not a dump of indicators.
 */
function explainSetup(r) {
  const dir = r.direction === 'bullish' ? 'long' : r.direction === 'bearish' ? 'short' : 'neutral';
  const sym = r.symbol ? toDisplaySymbol(r.symbol) : 'This';
  const head = `${sym} looks like a ${r.grade ? r.grade + ' ' : ''}${dir} setup`
    + (r.confidence != null ? ` at ${r.confidence}% confidence.` : '.');

  const points = [];
  if (r.regimeDetail && r.regimeDetail.label) points.push(`the market is ${r.regimeDetail.label.toLowerCase()}`);
  if (r.withTrend) points.push('it trades with the trend');
  else if (r.counterTrend) points.push('it fights the prevailing trend, which adds risk');
  if (r.context && r.context.htfRegime) points.push(`the ${r.context.htfInterval} timeframe ${r.context.htfAligned ? 'agrees' : 'disagrees'}`);
  if (r.context && r.context.fightingMarket) points.push('BTC is pushing the other way');
  else if (r.context && r.context.btcRegime && r.context.btcRegime !== 'range') points.push('BTC supports the direction');
  if (r.volumeConfirmed) points.push('volume is above average');
  if (r.positioning && r.positioning.fundingState && r.positioning.fundingState !== 'unknown') {
    points.push(`funding shows ${r.positioning.fundingState} crowded${r.positioning.squeezeRisk ? ' (squeeze risk)' : ''}`);
  }
  if (r.edge && r.edge.verdict === 'positive') points.push(`historically this has paid about +${r.edge.avgR}R`);
  else if (r.edge && r.edge.verdict === 'negative') points.push('but its historical edge here is negative');
  if (r.fakeout) {
    const fp = Math.round(r.fakeout.probability * 100);
    points.push(fp >= 55 ? `fakeout risk is high (${fp}%)` : `fakeout risk looks ${fp <= 30 ? 'low' : 'moderate'} (${fp}%)`);
  }

  const body = points.length ? capitalize(joinNatural(points)) + '.' : '';
  return [head, body].filter(Boolean).join(' ');
}

function joinNatural(arr) {
  if (arr.length <= 1) return arr.join('');
  return arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1];
}
function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

module.exports = { explainSetup };
