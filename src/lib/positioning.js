'use strict';

/**
 * Derivatives positioning as a free "whale" proxy.
 *
 * Funding rate reveals which side the crowd is leaning: positive funding means
 * longs are paying shorts (long-crowded), negative means the reverse. Extremes
 * are a warning, not a green light:
 *
 *   - A setup pointing the SAME way the crowd is already piled (e.g. bullish
 *     while longs are very crowded) is lower quality — you'd be late, and an
 *     over-leveraged crowd is squeeze fuel AGAINST you. Score is reduced.
 *   - A setup pointing AGAINST an extreme crowd (e.g. bullish while shorts are
 *     very crowded) has squeeze fuel in its favour. Small boost.
 *
 * Thresholds are per-settlement funding (MEXC settles ~every 8h).
 */

const FUNDING_ELEVATED = 0.0003; // 0.03%
const FUNDING_EXTREME = 0.0008;  // 0.08%

function classifyFunding(fr) {
  if (fr == null || !Number.isFinite(fr)) return { state: 'unknown', level: 'none', fundingRate: null };
  const mag = Math.abs(fr);
  const level = mag >= FUNDING_EXTREME ? 'extreme' : mag >= FUNDING_ELEVATED ? 'elevated' : 'normal';
  const state = fr > 0 ? 'longs' : fr < 0 ? 'shorts' : 'balanced';
  return { state, level, fundingRate: fr };
}

/**
 * Score adjustment and note for a setup, given funding and the setup direction.
 * @returns {{adjust:number, note:string|null, squeezeRisk:boolean, funding:object}}
 */
function positioningAdjust({ fundingRate, direction }) {
  const funding = classifyFunding(fundingRate);
  const base = { adjust: 0, note: null, squeezeRisk: false, funding };
  if (funding.level === 'none' || funding.state === 'unknown' || funding.state === 'balanced') return base;

  const crowdedLongs = funding.state === 'longs';
  const crowdedShorts = funding.state === 'shorts';

  if (direction === 'bullish') {
    if (crowdedLongs && funding.level === 'extreme') return { adjust: -8, note: '⚠ Longs very crowded (high funding) — late / squeeze-down risk', squeezeRisk: true, funding };
    if (crowdedLongs && funding.level === 'elevated') return { adjust: -3, note: 'Longs somewhat crowded (elevated funding)', squeezeRisk: false, funding };
    if (crowdedShorts && funding.level === 'extreme') return { adjust: 5, note: 'Shorts crowded — squeeze fuel in your favour ↑', squeezeRisk: false, funding };
    return base;
  }
  if (direction === 'bearish') {
    if (crowdedShorts && funding.level === 'extreme') return { adjust: -8, note: '⚠ Shorts very crowded (negative funding) — squeeze-up risk', squeezeRisk: true, funding };
    if (crowdedShorts && funding.level === 'elevated') return { adjust: -3, note: 'Shorts somewhat crowded (elevated negative funding)', squeezeRisk: false, funding };
    if (crowdedLongs && funding.level === 'extreme') return { adjust: 5, note: 'Longs crowded — squeeze fuel in your favour ↓', squeezeRisk: false, funding };
    return base;
  }
  // neutral setup: just surface an extreme as squeeze risk context
  if (funding.level === 'extreme') return { adjust: 0, note: `Funding extreme (${funding.state} crowded) — squeeze risk`, squeezeRisk: true, funding };
  return base;
}

module.exports = { classifyFunding, positioningAdjust, FUNDING_ELEVATED, FUNDING_EXTREME };
