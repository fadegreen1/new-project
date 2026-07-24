'use strict';

/**
 * Technical indicators. Pure, dependency-free, and unit-tested.
 *
 * All functions take an array of numbers (oldest first) and return an array of
 * the same length, with `null` during the warmup period so indices line up with
 * the input candles. This lets signal detection look at the latest bar (and the
 * one before it, for crosses) by simple indexing.
 */

/** Simple moving average. */
function sma(values, period) {
  const out = new Array(values.length).fill(null);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** Exponential moving average, seeded with the SMA of the first `period`. */
function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  seed /= period;
  out[period - 1] = seed;
  for (let i = period; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

/** Wilder's RSI. Returns values in [0, 100]. */
function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gainSum += d; else lossSum -= d;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = rsiFrom(avgGain, avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    const gain = d > 0 ? d : 0;
    const loss = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = rsiFrom(avgGain, avgLoss);
  }
  return out;
}

function rsiFrom(avgGain, avgLoss) {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** Population standard deviation over a trailing window. */
function rollingStd(values, period) {
  const out = new Array(values.length).fill(null);
  const means = sma(values, period);
  for (let i = period - 1; i < values.length; i++) {
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (values[j] - means[i]) ** 2;
    out[i] = Math.sqrt(sq / period);
  }
  return out;
}

/**
 * Bollinger Bands. Returns arrays for mid/upper/lower and `width`
 * = (upper - lower) / mid (a normalised measure of volatility).
 */
function bollinger(values, period = 20, mult = 2) {
  const mid = sma(values, period);
  const std = rollingStd(values, period);
  const upper = new Array(values.length).fill(null);
  const lower = new Array(values.length).fill(null);
  const width = new Array(values.length).fill(null);
  for (let i = 0; i < values.length; i++) {
    if (mid[i] == null || std[i] == null) continue;
    upper[i] = mid[i] + mult * std[i];
    lower[i] = mid[i] - mult * std[i];
    width[i] = mid[i] !== 0 ? (upper[i] - lower[i]) / mid[i] : null;
  }
  return { mid, upper, lower, width };
}

/**
 * Highest high / lowest low over the PRIOR `period` bars (excluding the current
 * bar) — used to detect a breakout of the recent range by the current close.
 */
function priorExtremes(highs, lows, period) {
  const hi = new Array(highs.length).fill(null);
  const lo = new Array(lows.length).fill(null);
  for (let i = period; i < highs.length; i++) {
    let h = -Infinity;
    let l = Infinity;
    for (let j = i - period; j < i; j++) {
      if (highs[j] > h) h = highs[j];
      if (lows[j] < l) l = lows[j];
    }
    hi[i] = h;
    lo[i] = l;
  }
  return { priorHigh: hi, priorLow: lo };
}

/** True Range per bar (needs previous close). Index 0 uses high-low only. */
function trueRange(high, low, close) {
  const out = new Array(close.length).fill(null);
  for (let i = 0; i < close.length; i++) {
    if (i === 0) { out[i] = high[i] - low[i]; continue; }
    const a = high[i] - low[i];
    const b = Math.abs(high[i] - close[i - 1]);
    const c = Math.abs(low[i] - close[i - 1]);
    out[i] = Math.max(a, b, c);
  }
  return out;
}

/** Wilder's Average True Range — a volatility measure in price units. */
function atr(high, low, close, period = 14) {
  const tr = trueRange(high, low, close);
  const out = new Array(close.length).fill(null);
  if (close.length <= period) return out;
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += tr[i];
  let prev = sum / period;
  out[period] = prev;
  for (let i = period + 1; i < close.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

/** The percentile rank (0..1) of the last value within the trailing window. */
function percentileRankOfLast(values, window) {
  const clean = values.filter((v) => v != null);
  if (clean.length === 0) return null;
  const last = clean[clean.length - 1];
  const slice = clean.slice(Math.max(0, clean.length - window));
  const below = slice.filter((v) => v < last).length;
  return below / slice.length;
}

module.exports = { sma, ema, rsi, rollingStd, bollinger, priorExtremes, percentileRankOfLast, trueRange, atr };
