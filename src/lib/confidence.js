'use strict';

/**
 * Confidence Engine — a transparent, weighted blend of quality factors,
 * deliberately DISTINCT from the setup score. Where the score weights the raw
 * technical signals, confidence emphasises corroboration and risk: historical
 * edge, fakeout resistance, funding positioning, higher-timeframe and BTC
 * agreement, volatility. It never simply mirrors the score.
 *
 * Guardrail: no single factor exceeds ~16% of the total, so nothing dominates.
 */

const WEIGHTS = {
  trend: 0.16,        // setup with the local trend
  htf: 0.12,          // higher-timeframe agreement
  btc: 0.10,          // BTC market alignment
  volume: 0.10,       // volume confirmation
  funding: 0.08,      // funding / crowd positioning
  oi: 0.05,           // open-interest support
  edge: 0.15,         // historical expectancy (backtest)
  volatility: 0.06,   // volatility sanity
  fakeout: 0.12,      // fakeout resistance (1 - fakeout prob)
  regime: 0.06,       // regime fit
  structure: 0.06,    // volume-profile location + fair-value-gap support
};

/**
 * Blend factor values (each {value:0..1, label, note}) into a 0-100 confidence.
 * Pure and directly unit-tested.
 */
function blendConfidence(factors) {
  let sum = 0;
  let wsum = 0;
  const contributions = [];
  for (const [key, weight] of Object.entries(WEIGHTS)) {
    const f = factors[key];
    if (!f || f.value == null) continue;
    const value = Math.max(0, Math.min(1, f.value));
    sum += weight * value;
    wsum += weight;
    contributions.push({ key, label: f.label, value, weight, note: f.note || null });
  }
  const confidence = wsum > 0 ? Math.round((100 * sum) / wsum) : 0;
  contributions.sort((a, b) => b.value * b.weight - a.value * a.weight);
  return { confidence, contributions };
}

/** Map confidence + historical edge verdict to a letter grade. */
function gradeFor(confidence, edgeVerdict) {
  let g = confidence >= 85 ? 'A+' : confidence >= 75 ? 'A' : confidence >= 62 ? 'B' : confidence >= 48 ? 'C' : 'D';
  const order = ['D', 'C', 'B', 'A', 'A+'];
  if (edgeVerdict === 'negative') g = order[Math.max(0, order.indexOf(g) - 1)]; // demote proven-losers
  return g;
}

/**
 * Derive normalised factor values from a scan context. Kept separate from the
 * blend so the weighting math can be tested in isolation.
 */
function deriveFactors(ctx) {
  const { direction, withTrend, counterTrend, volumeConfirmed, context = {}, positioning = {}, edge, regime, fakeout, structure } = ctx;
  const f = {};

  f.trend = { label: 'Trend strength', value: withTrend ? 1 : counterTrend ? 0.15 : 0.55, note: withTrend ? 'with the trend' : counterTrend ? 'against the trend' : 'neutral trend' };

  f.htf = { label: 'HTF agreement', value: context.htfAligned ? 1 : context.htfRegime ? 0.2 : 0.55, note: context.htfRegime ? `${context.htfInterval} ${context.htfRegime}` : 'unknown' };

  f.btc = { label: 'BTC alignment', value: context.fightingMarket ? 0.15 : context.btcRegime ? 0.9 : 0.55, note: context.btcRegime ? `BTC ${context.btcRegime}` : 'unknown' };

  f.volume = { label: 'Volume confirmation', value: volumeConfirmed ? 1 : 0.45, note: volumeConfirmed ? 'above average' : 'unremarkable' };

  // Funding: neutral is good; being on the crowded side (esp. extreme) is bad;
  // being against an extreme crowd is favourable (squeeze fuel).
  f.funding = { label: 'Funding positioning', value: fundingValue(positioning, direction), note: positioning.fundingState ? `${positioning.fundingState} crowded` : 'unknown' };

  f.oi = { label: 'Open interest', value: oiValue(positioning), note: positioning.oiChangePct != null ? `OI ${positioning.oiChangePct >= 0 ? '+' : ''}${positioning.oiChangePct}%` : 'unknown' };

  f.edge = { label: 'Historical expectancy', value: edgeValue(edge), note: edge ? edgeNote(edge) : 'unknown' };

  f.volatility = { label: 'Volatility', value: regime ? (regime.volatility === 'high' ? 0.4 : regime.volatility === 'low' ? 0.65 : 0.8) : 0.6, note: regime ? regime.volatility : 'unknown' };

  f.fakeout = { label: 'Fakeout resistance', value: fakeout ? 1 - fakeout.probability : 0.6, note: fakeout ? `${Math.round(fakeout.probability * 100)}% fakeout risk` : 'unknown' };

  f.regime = { label: 'Regime fit', value: regimeFit(regime, direction), note: regime ? regime.label : 'unknown' };

  f.structure = { label: 'Market structure', value: structureValue(direction, structure), note: structure && structure.volumeProfile ? structure.volumeProfile.location : 'unknown' };

  return f;
}

function structureValue(direction, structure) {
  if (!structure) return 0.55;
  let v = 0.55;
  const loc = structure.volumeProfile && structure.volumeProfile.location;
  if (loc) {
    if (direction === 'bullish') v = loc === 'above value' ? 0.75 : loc === 'inside value' ? 0.6 : 0.4;
    else if (direction === 'bearish') v = loc === 'below value' ? 0.75 : loc === 'inside value' ? 0.6 : 0.4;
  }
  const fvg = structure.fvg;
  if (fvg) {
    if (direction === 'bullish' && fvg.nearestBelow) v = Math.min(1, v + 0.1); // support to fall back on
    if (direction === 'bearish' && fvg.nearestAbove) v = Math.min(1, v + 0.1);
  }
  return v;
}

function fundingValue(p, direction) {
  if (!p || !p.fundingState || p.fundingState === 'unknown') return 0.55;
  if (p.fundingLevel === 'normal') return 0.85; // neutral funding is healthy
  const crowdedWithUs = (direction === 'bullish' && p.fundingState === 'longs') || (direction === 'bearish' && p.fundingState === 'shorts');
  if (crowdedWithUs) return p.fundingLevel === 'extreme' ? 0.15 : 0.4; // late / squeeze risk
  return p.fundingLevel === 'extreme' ? 0.8 : 0.65; // against the crowd = fuel
}
function oiValue(p) {
  if (!p || p.oiChangePct == null) return 0.55;
  if (p.oiChangePct > 3) return 0.8;   // fresh money entering
  if (p.oiChangePct < -3) return 0.4;  // positions leaving
  return 0.6;
}
function edgeValue(edge) {
  if (!edge || !edge.verdict) return 0.5;
  if (edge.verdict === 'positive') return Math.min(1, 0.65 + (edge.avgR || 0) * 0.2);
  if (edge.verdict === 'negative') return 0.1;
  return 0.5; // unproven
}
function edgeNote(edge) {
  if (edge.verdict === 'positive') return `+${edge.avgR}R over ${edge.count} trades`;
  if (edge.verdict === 'negative') return `negative (${edge.avgR}R)`;
  return `unproven (${edge.count || 0} trades)`;
}
function regimeFit(regime, direction) {
  if (!regime) return 0.55;
  if (regime.trend === 'up' && direction === 'bullish') return 0.9;
  if (regime.trend === 'down' && direction === 'bearish') return 0.9;
  if (regime.trend === 'range') return 0.55;
  return 0.3; // directional setup against a directional regime
}

module.exports = { blendConfidence, gradeFor, deriveFactors, WEIGHTS };
