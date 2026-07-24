'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeSetup, scoreSetup } = require('../src/lib/setup');
const { atr } = require('../src/lib/indicators');

function candlesFromCloses(closes, vols) {
  return {
    open: closes.slice(),
    high: closes.map((c) => c * 1.002),
    low: closes.map((c) => c * 0.998),
    close: closes.slice(),
    volume: vols || closes.map(() => 1),
  };
}

// --- pure scoring logic ---
test('agreement scores higher than conflict', () => {
  const agree = scoreSetup({ bullWeight: 40, bearWeight: 0 });
  const conflict = scoreSetup({ bullWeight: 40, bearWeight: 30 });
  assert.ok(agree.score > conflict.score);
  assert.equal(agree.direction, 'bullish');
});

test('with-trend scores higher than counter-trend', () => {
  const withTrend = scoreSetup({ bullWeight: 30, bearWeight: 0, regime: 'uptrend' });
  const counter = scoreSetup({ bullWeight: 30, bearWeight: 0, regime: 'downtrend' });
  assert.ok(withTrend.score > counter.score);
});

test('volume + momentum boosts the score', () => {
  const noVol = scoreSetup({ bullWeight: 30, bearWeight: 0, hasMomentum: true, volumeConfirmed: false });
  const vol = scoreSetup({ bullWeight: 30, bearWeight: 0, hasMomentum: true, volumeConfirmed: true });
  assert.ok(vol.score > noVol.score);
});

test('score is clamped to [0,100] and direction is neutral when balanced', () => {
  const s = scoreSetup({ bullWeight: 20, bearWeight: 20 });
  assert.equal(s.direction, 'neutral');
  assert.ok(s.score >= 0 && s.score <= 100);
});

// --- full analysis ---
test('analyzeSetup returns a structured, scored setup', () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + i); // steady uptrend
  const r = analyzeSetup(candlesFromCloses(closes));
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.ok(['bullish', 'bearish', 'neutral'].includes(r.direction));
  assert.equal(r.regime, 'uptrend');
  assert.ok(r.atr > 0);
  assert.ok(Array.isArray(r.reasons) && r.reasons.length > 0);
});

test('suggested stop sits below price for bullish, above for bearish', () => {
  const up = Array.from({ length: 60 }, (_, i) => 100 + i * 1.5);
  const rUp = analyzeSetup(candlesFromCloses(up));
  if (rUp.direction === 'bullish' && rUp.suggestedStop != null) {
    assert.ok(rUp.suggestedStop < rUp.lastPrice);
  }
  const down = Array.from({ length: 60 }, (_, i) => 200 - i * 1.5);
  const rDown = analyzeSetup(candlesFromCloses(down));
  if (rDown.direction === 'bearish' && rDown.suggestedStop != null) {
    assert.ok(rDown.suggestedStop > rDown.lastPrice);
  }
});

test('a volume spike sets volumeConfirmed', () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + i);
  const vols = closes.map(() => 1);
  vols[vols.length - 1] = 10; // spike on the last bar
  const r = analyzeSetup(candlesFromCloses(closes, vols));
  assert.equal(r.volumeConfirmed, true);
});
