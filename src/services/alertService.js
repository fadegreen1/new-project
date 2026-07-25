'use strict';

const { scanWatchlist } = require('./scanService');
const telegram = require('../lib/telegram');
const { escapeHtml } = require('../lib/telegram');
const { toDisplaySymbol } = require('../lib/symbol');
const { isDbReady } = require('../config/db');
const AlertState = require('../models/AlertState');

const COOLDOWN_MS = Number(process.env.ALERT_COOLDOWN_MS) || 4 * 60 * 60 * 1000; // 4h
const MIN_SCORE = Number(process.env.ALERT_MIN_SCORE) || 55; // only alert strong setups
// Backtest-gated alerts: suppress setups whose historical edge is proven
// negative on that symbol/timeframe. Unproven (too little data) still alerts.
const REQUIRE_EDGE = process.env.ALERT_REQUIRE_EDGE !== 'false'; // on by default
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
  const requireEdge = opts.requireEdge != null ? opts.requireEdge : REQUIRE_EDGE;
  // Alerts compute the full historical edge (backtest) so gating is accurate.
  const out = await scanWatchlist(opts.symbols, { interval, edgeMode: requireEdge ? 'full' : 'cache' });

  // Only alert strong, directional setups — and only if we haven't already
  // alerted this symbol+direction within the cooldown. Dedup key is the
  // direction, so a persistent bullish setup isn't re-sent every run.
  const fresh = [];
  let gated = 0;
  for (const r of out.results) {
    if (r.score < minScore || r.direction === 'neutral') continue;

    // Backtest gate: drop setups with a proven-negative historical edge.
    if (requireEdge && r.edge && r.edge.verdict === 'negative') { gated++; continue; }

    if (opts.force || (await shouldFire(r.symbol, interval, r.direction))) {
      await markFired(r.symbol, interval, r.direction);
      fresh.push(r);
    }
  }

  const totalNew = fresh.length;
  if (!totalNew) {
    return { sent: false, newSignals: 0, symbolsWithSignals: 0, gated, scannedAt: out.scannedAt, minScore };
  }

  if (!telegram.isConfigured()) {
    return { sent: false, newSignals: totalNew, symbolsWithSignals: fresh.length, scannedAt: out.scannedAt, note: 'Telegram not configured; nothing sent.' };
  }
  const chatId = opts.chatId || telegram.defaultChatId();
  if (!chatId) {
    return { sent: false, newSignals: totalNew, symbolsWithSignals: fresh.length, scannedAt: out.scannedAt, note: 'No TELEGRAM_CHAT_ID set; nothing sent.' };
  }

  const payload = { ...out, results: fresh };
  await telegram.sendMessage(chatId, formatScanMessage(payload, { title: '🔔 New setups' }), {
    parseMode: 'HTML',
    replyMarkup: scanKeyboard(payload),
  });
  return { sent: true, newSignals: totalNew, symbolsWithSignals: fresh.length, gated, scannedAt: out.scannedAt };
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
// Clean HTML formatting for Telegram (parse_mode: HTML). Numbers are wrapped in
// <code> for a tidy monospaced look; dynamic text is escaped.
function formatScanMessage(out, { title = '📡 Scan', minScore = 0 } = {}) {
  const lines = [`<b>${escapeHtml(title)}</b> · ${escapeHtml(out.interval)}`];

  const shown = out.results.filter((r) => r.score >= minScore && r.count > 0);
  if (!shown.length) {
    lines.push(minScore > 0 ? `No setups scoring ≥ ${minScore} right now.` : 'No setups on the watchlist right now.');
  } else {
    for (const r of shown) { lines.push(''); lines.push(...formatSetupCard(r)); }
  }
  if (out.errors && out.errors.length) lines.push(`\n<i>(${out.errors.length} symbol(s) unavailable)</i>`);
  lines.push('');
  lines.push('<i>Setups, not predictions. You decide, size it, log it.</i>');
  return lines.join('\n');
}

/** Concise per-setup card. Uses the confidence layer when present, else falls
 *  back to the plain scored format (backward-compatible). */
function formatSetupCard(r) {
  const icon = r.direction === 'bullish' ? '🟢' : r.direction === 'bearish' ? '🔴' : '⚪️';
  const sym = escapeHtml(toDisplaySymbol(r.symbol));
  const out = [];

  if (r.confidence != null) {
    out.push(`${icon} <b>${sym}</b>  <code>${fmtPrice(r.lastPrice)}</code>`);
    out.push(`Score <b>${r.score}</b> · Conf <b>${r.confidence}%</b> · Grade <b>${escapeHtml(r.grade || '—')}</b>`);
    if (r.regimeDetail) out.push(`Regime: ${escapeHtml(r.regimeDetail.label)}`);
    const line3 = [];
    if (r.context && r.context.htfRegime) line3.push(`HTF ${escapeHtml(r.context.htfInterval)} ${escapeHtml(r.context.htfRegime)}${r.context.htfAligned ? '✔' : '✗'}`);
    if (r.fakeout) line3.push(`Fakeout ${Math.round(r.fakeout.probability * 100)}%`);
    if (r.context && r.context.fightingMarket) line3.push('⚠️ vs BTC');
    if (line3.length) out.push(line3.join(' · '));
    if (r.plan && r.plan.entry) out.push(`Entry <code>${fmtPrice(r.plan.entry.acceptableLow)}–${fmtPrice(r.plan.entry.acceptableHigh)}</code> · Stop <code>${fmtPrice(r.suggestedStop)}</code>`);
    if (r.plan && r.plan.takeProfits) out.push('TP ' + r.plan.takeProfits.map((t) => `<code>${fmtPrice(t.level)}</code>`).join(' / '));
    const tail = [];
    if (r.edge && r.edge.verdict) tail.push(edgeLabel(r.edge).replace(/^📈 /, ''));
    if (r.expiresInMin) tail.push(`expires ~${r.expiresInMin}m`);
    if (tail.length) out.push(tail.join(' · '));
    const st = structureBits(r.structure);
    if (st) out.push(`<i>${escapeHtml(st)}</i>`);
    if (r.explanation) out.push(`<i>${escapeHtml(r.explanation)}</i>`);
    return out;
  }

  // Fallback (engine disabled)
  const ctx = r.counterTrend ? ' ⚠️ counter-trend' : r.withTrend ? ' · with-trend' : '';
  out.push(`${icon} <b>${sym}</b>  <code>${fmtPrice(r.lastPrice)}</code>  —  <b>${r.score}</b>/100 ${escapeHtml(r.direction)}${ctx}`);
  for (const s of r.signals || []) out.push(`   ${s.direction === 'bullish' ? '↑' : s.direction === 'bearish' ? '↓' : '•'} ${escapeHtml(s.label)}`);
  if (r.suggestedStop != null) out.push(`   🎯 stop ~<code>${fmtPrice(r.suggestedStop)}</code>`);
  return out;
}

/** Inline keyboard: one "Size {SYMBOL}" button per setup, linking to the calculator. */
function scanKeyboard(out, { minScore = 0, limit = 6 } = {}) {
  const base = process.env.APP_BASE_URL ? process.env.APP_BASE_URL.replace(/\/$/, '') : null;
  if (!base) return undefined;
  const shown = out.results.filter((r) => r.score >= minScore && r.count > 0 && r.direction !== 'neutral').slice(0, limit);
  if (!shown.length) return undefined;
  const rows = shown.map((r) => {
    const side = r.direction === 'bearish' ? 'short' : 'long';
    let url = `${base}/?symbol=${encodeURIComponent(r.symbol)}&side=${side}&entry=${r.lastPrice}`;
    if (r.suggestedStop != null) url += `&stop=${r.suggestedStop}`;
    return [{ text: `📐 Size ${toDisplaySymbol(r.symbol)}`, url }];
  });
  return { inline_keyboard: rows };
}

/** One compact line summarising market structure (value area / FVG / session / vol). */
function structureBits(structure) {
  if (!structure) return '';
  const bits = [];
  if (structure.volumeProfile) bits.push(structure.volumeProfile.location);
  if (structure.fvg && structure.fvg.unfilled) bits.push(`${structure.fvg.unfilled} unfilled FVG`);
  if (structure.session) bits.push(structure.session.name);
  if (structure.volForecast) bits.push(`exp 24h ±${structure.volForecast.m24h}%`);
  if (structure.correlationBtc != null && Math.abs(structure.correlationBtc) >= 0.8) bits.push(`⚠️ ${structure.correlationBtc} corr BTC`);
  return bits.join(' · ');
}

/** Short label for a setup's historical edge. */
function edgeLabel(edge) {
  if (!edge || !edge.verdict) return '';
  if (edge.verdict === 'positive') return `📈 edge ✅ +${edge.avgR}R over ${edge.count} trades`;
  if (edge.verdict === 'unproven') return `📈 edge: unproven (${edge.count || 0} trades)`;
  if (edge.verdict === 'negative') return `📈 edge ⚠️ negative (${edge.avgR}R)`;
  return '📈 edge: n/a';
}

function fmtPrice(n) {
  if (n == null || !isFinite(n)) return '—';
  const abs = Math.abs(n);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 3 : 6;
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

module.exports = { runAlerts, formatScanMessage, scanKeyboard };
