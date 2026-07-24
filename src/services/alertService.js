'use strict';

const { scanWatchlist } = require('./scanService');
const telegram = require('../lib/telegram');
const { isDbReady } = require('../config/db');
const AlertState = require('../models/AlertState');

const COOLDOWN_MS = Number(process.env.ALERT_COOLDOWN_MS) || 4 * 60 * 60 * 1000; // 4h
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
  const out = await scanWatchlist(opts.symbols, { interval });

  // Keep only signals we haven't alerted within the cooldown.
  const fresh = [];
  for (const r of out.results) {
    const newSignals = [];
    for (const s of r.signals) {
      if (opts.force || (await shouldFire(r.symbol, interval, s.key))) {
        newSignals.push(s);
        await markFired(r.symbol, interval, s.key);
      }
    }
    if (newSignals.length) fresh.push({ ...r, signals: newSignals });
  }

  const totalNew = fresh.reduce((n, r) => n + r.signals.length, 0);
  if (!totalNew) {
    return { sent: false, newSignals: 0, symbolsWithSignals: 0, scannedAt: out.scannedAt };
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
function formatScanMessage(out, { title = '📡 Scan' } = {}) {
  const base = process.env.APP_BASE_URL ? process.env.APP_BASE_URL.replace(/\/$/, '') : null;
  const lines = [`${title} · ${out.interval}`];

  if (!out.results.length) {
    lines.push('No setups right now on the watchlist.');
  } else {
    for (const r of out.results) {
      const biasIcon = r.bias === 'bullish' ? '🟢' : r.bias === 'bearish' ? '🔴' : r.bias === 'mixed' ? '🟡' : '⚪️';
      lines.push('');
      lines.push(`${biasIcon} ${r.symbol}  (${fmtPrice(r.lastPrice)})  — ${r.bias}`);
      for (const s of r.signals) {
        const dir = s.direction === 'bullish' ? '↑' : s.direction === 'bearish' ? '↓' : '•';
        lines.push(`  ${dir} ${s.label}: ${s.detail}`);
      }
      if (base) {
        const side = r.bias === 'bearish' ? 'short' : 'long';
        lines.push(`  → Size it: ${base}/?symbol=${encodeURIComponent(r.symbol)}&side=${side}`);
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
