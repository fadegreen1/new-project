'use strict';

const { detectSignals } = require('./signals');
const { ema, atr, sma } = require('./indicators');

/**
 * Turn raw signals into a structured, scored SETUP. This is what makes the
 * scanner selective rather than noisy: agreeing signals stack, conflicting ones
 * cancel, counter-trend setups are penalised, and volume confirms.
 *
 * It is still a heuristic quality score, NOT a probability of profit — the only
 * honest way to know a signal's real edge is to backtest and journal it.
 */

const WEIGHTS = {
  breakout_up: 30, breakout_down: 30,
  trend_cross_up: 25, trend_cross_down: 25,
  rsi_oversold: 15, rsi_overbought: 15,
};
const ATR_STOP_MULT = 1.5;

function analyzeSetup(candles, opts = {}) {
  const { high, low, close, volume = [] } = candles;
  const base = detectSignals(candles, opts);
  const i = close.length - 1;

  // --- context: trend regime from EMA(50) ---
  const regime = computeRegime(candles);

  // --- volatility + volume ---
  const atrArr = atr(high, low, close, 14);
  const atrLast = atrArr[i];
  const volAvgArr = sma(volume, 20);
  const volAvg = volAvgArr[i];
  const lastVol = volume[i];
  const volumeConfirmed = Boolean(volAvg && lastVol && lastVol > 1.5 * volAvg);

  // --- weigh each signal by direction and strength ---
  let bull = 0, bear = 0, squeezeStrength = 0, hasMomentum = false;
  const signals = base.signals.map((s) => {
    const strength = signalStrength(s, base.snapshot, close[i], atrLast);
    const w = (WEIGHTS[s.key] || 0) * strength;
    if (s.key === 'squeeze') squeezeStrength = strength;
    if (s.direction === 'bullish') bull += w;
    else if (s.direction === 'bearish') bear += w;
    if (['breakout_up', 'breakout_down', 'trend_cross_up', 'trend_cross_down'].includes(s.key)) hasMomentum = true;
    return { ...s, strength: round2(strength) };
  });

  const { score, direction } = scoreSetup({
    bullWeight: bull, bearWeight: bear, regime,
    volumeConfirmed, hasMomentum, squeezeBoost: squeezeStrength * 8,
  });

  // --- ATR-based suggested stop (direction-aware) ---
  let suggestedStop = null;
  if (atrLast && direction !== 'neutral') {
    suggestedStop = direction === 'bullish'
      ? close[i] - ATR_STOP_MULT * atrLast
      : close[i] + ATR_STOP_MULT * atrLast;
    suggestedStop = roundLike(suggestedStop, close[i]);
  }

  return {
    lastPrice: close[i],
    regime,
    direction,
    score,
    volumeConfirmed,
    atr: atrLast != null ? roundLike(atrLast, close[i]) : null,
    suggestedStop,
    withTrend: (direction === 'bullish' && regime === 'uptrend') || (direction === 'bearish' && regime === 'downtrend'),
    counterTrend: (direction === 'bullish' && regime === 'downtrend') || (direction === 'bearish' && regime === 'uptrend'),
    count: signals.length,
    bias: base.bias,
    signals,
    reasons: buildReasons({ regime, direction, volumeConfirmed, signals }),
    snapshot: base.snapshot,
  };
}

/**
 * Trend regime from EMA(50): 'uptrend' | 'downtrend' | 'range'. Reused for the
 * scan symbol, the BTC market filter, and higher-timeframe confirmation.
 */
function computeRegime(candles) {
  const close = candles.close;
  if (!Array.isArray(close) || close.length < 55) return 'range';
  const i = close.length - 1;
  const ema50 = ema(close, 50);
  if (ema50[i] == null || ema50[Math.max(0, i - 5)] == null) return 'range';
  const slope = ema50[i] - ema50[i - 5];
  if (close[i] > ema50[i] && slope > 0) return 'uptrend';
  if (close[i] < ema50[i] && slope < 0) return 'downtrend';
  return 'range';
}

/**
 * Pure scoring function (unit-tested directly). Opposing evidence cancels via
 * net weight; volume + momentum boost; trend alignment adds, counter-trend
 * subtracts. Returns a 0..100 quality score and the net direction.
 */
function scoreSetup({ bullWeight = 0, bearWeight = 0, regime = 'range', volumeConfirmed = false, hasMomentum = false, squeezeBoost = 0 }) {
  const net = bullWeight - bearWeight;
  const direction = net > 1 ? 'bullish' : net < -1 ? 'bearish' : 'neutral';

  let score = Math.abs(net);
  if (volumeConfirmed && hasMomentum) score *= 1.15;
  if (direction === 'bullish') {
    if (regime === 'uptrend') score += 10;
    else if (regime === 'downtrend') score -= 12;
  } else if (direction === 'bearish') {
    if (regime === 'downtrend') score += 10;
    else if (regime === 'uptrend') score -= 12;
  }
  if (hasMomentum) score += squeezeBoost;

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, direction };
}

function signalStrength(s, snap, price, atrLast) {
  const clamp = (x) => Math.max(0.4, Math.min(1, x));
  switch (s.key) {
    case 'rsi_oversold': return snap.rsi != null ? clamp((30 - snap.rsi) / 20) : 0.6;
    case 'rsi_overbought': return snap.rsi != null ? clamp((snap.rsi - 70) / 20) : 0.6;
    // Breakout strength scaled by volatility: clearing the prior extreme by ~1
    // ATR is a decisive break. Falls back to a 2%-relative measure if ATR is
    // unavailable. This keeps genuine breakouts from being overridden by RSI.
    case 'breakout_up':
      if (!snap.priorHigh) return 0.6;
      return atrLast ? clamp((price - snap.priorHigh) / atrLast) : clamp((price - snap.priorHigh) / snap.priorHigh / 0.02);
    case 'breakout_down':
      if (!snap.priorLow) return 0.6;
      return atrLast ? clamp((snap.priorLow - price) / atrLast) : clamp((snap.priorLow - price) / snap.priorLow / 0.02);
    case 'trend_cross_up':
    case 'trend_cross_down':
      return (snap.emaFast != null && snap.emaSlow != null && atrLast)
        ? clamp(Math.abs(snap.emaFast - snap.emaSlow) / atrLast) : 0.6;
    case 'squeeze': return 0.7;
    default: return 0.6;
  }
}

function buildReasons({ regime, direction, volumeConfirmed, signals }) {
  const r = [];
  r.push(`Trend regime: ${regime}` + (direction !== 'neutral'
    ? ((direction === 'bullish' && regime === 'uptrend') || (direction === 'bearish' && regime === 'downtrend') ? ' (with trend)' : regime === 'range' ? '' : ' (counter-trend — riskier)')
    : ''));
  if (volumeConfirmed) r.push('Volume above average (confirmation)');
  signals.forEach((s) => r.push(`${s.label}: ${s.detail}`));
  return r;
}

function round2(n) { return Math.round(n * 100) / 100; }
function roundLike(n, ref) {
  const abs = Math.abs(ref);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 4 : 8;
  const f = Math.pow(10, dp);
  return Math.round(n * f) / f;
}

module.exports = { analyzeSetup, scoreSetup, computeRegime };
