'use strict';

const { rsi, ema, bollinger, priorExtremes, percentileRankOfLast } = require('./indicators');

/**
 * Detect trading SETUPS from candles. This does not predict the future — it
 * flags conditions that often precede a move, for a human to judge. Each signal
 * carries a direction (bullish / bearish / neutral) and a plain-English detail.
 *
 * @param {{open:number[],high:number[],low:number[],close:number[],volume?:number[]}} candles
 *        arrays in chronological order (oldest first)
 * @param {object} [opts]
 * @param {string[]} [opts.enabled]  which signal keys to run (default: all)
 * @returns {{count:number, bias:'bullish'|'bearish'|'mixed'|'none',
 *            signals:Array, snapshot:object}}
 */
function detectSignals(candles, opts = {}) {
  const { high, low, close } = candles;
  const enabled = opts.enabled || ['rsi', 'breakout', 'trend', 'squeeze'];
  const out = [];

  if (!Array.isArray(close) || close.length < 25) {
    return { count: 0, bias: 'none', signals: [], snapshot: { note: 'not enough candles' } };
  }
  const i = close.length - 1;

  const rsiArr = rsi(close, 14);
  const emaFast = ema(close, 9);
  const emaSlow = ema(close, 21);
  const bb = bollinger(close, 20, 2);
  const { priorHigh, priorLow } = priorExtremes(high, low, 20);

  // RSI overbought / oversold
  if (enabled.includes('rsi') && rsiArr[i] != null) {
    const r = rsiArr[i];
    if (r <= 30) out.push(sig('rsi_oversold', 'RSI oversold', 'bullish', `RSI ${r.toFixed(1)} (≤30) — stretched down, mean-reversion watch`));
    else if (r >= 70) out.push(sig('rsi_overbought', 'RSI overbought', 'bearish', `RSI ${r.toFixed(1)} (≥70) — stretched up, mean-reversion watch`));
  }

  // Breakout / breakdown of the prior 20-bar range
  if (enabled.includes('breakout') && priorHigh[i] != null) {
    if (close[i] > priorHigh[i]) out.push(sig('breakout_up', 'Breakout up', 'bullish', `Close ${fmt(close[i])} broke above 20-bar high ${fmt(priorHigh[i])}`));
    else if (close[i] < priorLow[i]) out.push(sig('breakout_down', 'Breakdown', 'bearish', `Close ${fmt(close[i])} broke below 20-bar low ${fmt(priorLow[i])}`));
  }

  // Trend flip: fast EMA crossing slow EMA on the latest bar
  if (enabled.includes('trend') && emaFast[i] != null && emaSlow[i] != null && emaFast[i - 1] != null && emaSlow[i - 1] != null) {
    const up = emaFast[i - 1] <= emaSlow[i - 1] && emaFast[i] > emaSlow[i];
    const down = emaFast[i - 1] >= emaSlow[i - 1] && emaFast[i] < emaSlow[i];
    if (up) out.push(sig('trend_cross_up', 'Trend cross up', 'bullish', 'Fast EMA(9) crossed above slow EMA(21)'));
    else if (down) out.push(sig('trend_cross_down', 'Trend cross down', 'bearish', 'Fast EMA(9) crossed below slow EMA(21)'));
  }

  // Volatility squeeze: Bollinger width in the lowest ~15% of the last 50 bars
  if (enabled.includes('squeeze') && bb.width[i] != null) {
    const pr = percentileRankOfLast(bb.width.slice(0, i + 1), 50);
    if (pr != null && pr <= 0.15) {
      out.push(sig('squeeze', 'Volatility squeeze', 'neutral', 'Bollinger bands tightest in ~50 bars — a breakout often follows (direction unknown)'));
    }
  }

  return {
    count: out.length,
    bias: bias(out),
    signals: out,
    snapshot: {
      close: close[i],
      rsi: rsiArr[i],
      emaFast: emaFast[i],
      emaSlow: emaSlow[i],
      priorHigh: priorHigh[i],
      priorLow: priorLow[i],
      bbWidth: bb.width[i],
    },
  };
}

function sig(key, label, direction, detail) {
  return { key, label, direction, detail };
}

function bias(signals) {
  const bull = signals.filter((s) => s.direction === 'bullish').length;
  const bear = signals.filter((s) => s.direction === 'bearish').length;
  if (bull && bear) return 'mixed';
  if (bull) return 'bullish';
  if (bear) return 'bearish';
  return signals.length ? 'neutral' : 'none';
}

function fmt(n) {
  const abs = Math.abs(n);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 3 : 6;
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

module.exports = { detectSignals };
