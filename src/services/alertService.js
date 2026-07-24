'use strict';

const { scanWatchlist } = require('./scanService');
const telegram = require('../lib/telegram');
const { isDbReady } = require('../config/db');
const AlertState = require('../models/AlertState');

const COOLDOWN_MS = Number(process.env.ALERT_COOLDOWN_MS) || 4 * 60 * 60 * 1000; // 4h
const MIN_SCORE = Number(process.env.ALERT_MIN_SCORE) || 55; // only alert strong setups
const memFired = new Map(); // fallback dedup when Mongo is down: key -> ts

/**
 * Scan the watchlist and push any NEW setups to Telegram. De-duplicated so the
 * same signal is not re-sent within the cooldown, surviving cold starts via
 * Mongo (with an in-memory fallback).
 *
 * @param {object} [opts]
 * @param {string[]} [opts.symbols]
 * @param {string} [opts.interval]
 * @param {boolean} [opts.force]   ignore cooldown (manual /scan style)
 * @param {string} [opts.chatId]   override the default alert chat
 * @returns {Promise<{sent:boolean, newSignals:number, symbolsWithSignals:number, scannedAt:string, note?:string}>}
 */
async function runAlerts(opts = {}) {
  const interval = opts.interval || 'Min15';
  const minScore = opts.minScore != null ? opts.minScore : MIN_SCORE;
  const out = await scanWatchlist(opts.symbols, { interval });

  // Only alert strong, directional setups — and only if we haven't already
  // alerted this symbol+direction within the cooldown. Dedup key is the
  // direction, so a persistent bullish setup isn't re-sent every run.
  const fresh = [];
  for (const r of out.results) {
    if (r.score < minScore || r.direction === 'neutral') continue;
    if (opts.force || (await shouldFire(r.symbol, interval, r.direction))) {
      await markFired(r.symbol, interval, r.direction);
      fresh.push(r);
    }
  }

  const totalNew = fresh.length;
  if (!totalNew) {
    return { sent: false, newSignals: 0, symbolsWithSignals: 0, scannedAt: out.scannedAt, minScore };
  }

  if (!telegram.isConfigured()) {
    return { sent: false, newSignals: totalNew, symbolsWithSignals: fresh.length, scannedAt: out.scannedAt, note: 'Telegram not configured; nothing sent.' };
  }
  const chatId = opts.chatId || telegram.defaultChatId();
  if (!chatId) {
    return { sent: false, newSignals: totalNew, symbolsWithSignals: fresh.length, scannedAt: out.scannedAt, note: 'No TELEGRAM_CHAT_ID set; nothing sent.' };
  }

  await telegram.sendMessage(chatId, formatScanMessage({ ...out, results: fresh }, { title: '🔔 New setups' }));
  return { sent: true, newSignals: totalNew, symbolsWithSignals: fresh.length, scannedAt: out.scannedAt };
}

async function shouldFire(symbol, interval, signalKey) {
  const now = Date.now();
  if (isDbReady()) {
    const doc = await AlertState.findOne({ symbol, interval, signalKey }).lean();
    return !doc || now - new Date(doc.firedAt).getTime() >= COOLDOWN_MS;
  }
  const ts = memFired.get(memKey(symbol, interval, signalKey));
  return !ts || now - ts >= COOLDOWN_MS;
}

async function markFired(symbol, interval, signalKey) {
  const now = new Date();
  memFired.set(memKey(symbol, interval, signalKey), now.getTime());
  if (isDbReady()) {
    try {
      await AlertState.findOneAndUpdate(
        { symbol, interval, signalKey },
        { firedAt: now },
        { upsert: true }
      );
    } catch { /* dedup persistence is best-effort */ }
  }
}

const memKey = (a, b, c) => `${a}|${b}|${c}`;

/**
 * Format a scan result as a Telegram/plain-text message. Reused by /scan
 * command and scheduled alerts.
 */
function formatScanMessage(out, { title = '📡 Scan', minScore = 0 } = {}) {
  const base = process.env.APP_BASE_URL ? process.env.APP_BASE_URL.replace(/\/$/, '') : null;
  const lines = [`${title} · ${out.interval}`];

  const shown = out.results.filter((r) => r.score >= minScore && r.count > 0);
  if (!shown.length) {
    lines.push(minScore > 0 ? `No setups scoring ≥ ${minScore} right now.` : 'No setups on the watchlist right now.');
  } else {
    for (const r of shown) {
      const icon = r.direction === 'bullish' ? '🟢' : r.direction === 'bearish' ? '🔴' : '⚪️';
      const ctx = r.counterTrend ? ' ⚠counter-trend' : r.withTrend ? ' ·with-trend' : '';
      lines.push('');
      lines.push(`${icon} ${r.symbol}  ${fmtPrice(r.lastPrice)}  — score ${r.score}/100 ${r.direction}${ctx}`);
      lines.push(`  regime ${r.regime}${r.volumeConfirmed ? ' · vol✔' : ''}`);
      if (r.context && (r.context.btcRegime || r.context.htfRegime)) {
        const c = r.context;
        const bits = [];
        if (c.btcRegime) bits.push(`BTC ${c.btcRegime}${c.fightingMarket ? ' ⚠fighting' : ''}`);
        if (c.htfRegime && c.htfInterval) bits.push(`${c.htfInterval} ${c.htfRegime}${c.htfAligned ? ' ✔' : ''}`);
        lines.push(`  context: ${bits.join(' · ')}`);
      }
      if (r.positioning && r.positioning.fundingRate != null) {
        const p = r.positioning;
        lines.push(`  funding ${(p.fundingRate * 100).toFixed(3)}% (${p.fundingState} crowded${p.squeezeRisk ? ', ⚠ squeeze risk' : ''})`
          + (p.oiChangePct != null ? ` · OI ${p.oiChangePct >= 0 ? '+' : ''}${p.oiChangePct}%` : ''));
      }
      for (const s of r.signals) {
        const dir = s.direction === 'bullish' ? '↑' : s.direction === 'bearish' ? '↓' : '•';
        lines.push(`  ${dir} ${s.label}: ${s.detail}`);
      }
      if (base && r.direction !== 'neutral') {
        const side = r.direction === 'bearish' ? 'short' : 'long';
        let link = `${base}/?symbol=${encodeURIComponent(r.symbol)}&side=${side}&entry=${r.lastPrice}`;
        if (r.suggestedStop != null) link += `&stop=${r.suggestedStop}`;
        lines.push(`  → Size it${r.suggestedStop != null ? ` (stop ~${fmtPrice(r.suggestedStop)})` : ''}: ${link}`);
      }
    }
  }
  if (out.errors && out.errors.length) {
    lines.push('');
    lines.push(`(${out.errors.length} symbol(s) could not be fetched)`);
  }
  lines.push('');
  lines.push('Setups, not predictions — you decide, size with the calculator, log it.');
  return lines.join('\n');
}

function fmtPrice(n) {
  if (n == null || !isFinite(n)) return '—';
  const abs = Math.abs(n);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 3 : 6;
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

module.exports = { runAlerts, formatScanMessage };
