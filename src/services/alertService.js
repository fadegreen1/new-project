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
  const shownCount = out.results.filter((r) => r.score >= minScore && r.count > 0).length;
  const lines = [
    `<b>${escapeHtml(title)}</b>`,
    `<i>${shownCount} setup${shownCount === 1 ? '' : 's'} · ${escapeHtml(out.interval)}</i>`,
  ];

  const shown = out.results.filter((r) => r.score >= minScore && r.count > 0);
  if (!shown.length) {
    lines.push('');
    lines.push(minScore > 0 ? `😴 No setups scoring ≥ ${minScore} right now.` : '😴 No setups on the watchlist right now.');
    lines.push('<i>Fewer, higher-quality alerts by design.</i>');
  } else {
    shown.forEach((r, idx) => {
      lines.push('');
      if (idx > 0) { lines.push('━━━━━━━━━━━━'); lines.push(''); }
      lines.push(...formatSetupCard(r));
    });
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
    // Header: symbol · grade · confidence, then price
    out.push(`${icon} <b>${sym}</b>   ${escapeHtml(r.grade || '—')} · ${r.confidence}% conf`);
    out.push(`💵 <code>${fmtPrice(r.lastPrice)}</code>  ·  score ${r.score}/100 · ${escapeHtml(r.direction)}`);

    // Context group
    const ctxBits = [];
    if (r.regimeDetail) ctxBits.push(`🧭 ${escapeHtml(r.regimeDetail.label)}`);
    if (r.context && r.context.htfRegime) ctxBits.push(`🔭 HTF ${escapeHtml(r.context.htfInterval)} ${r.context.htfAligned ? '✔' : '✗'}`);
    if (r.fakeout) ctxBits.push(`🎭 fakeout ${Math.round(r.fakeout.probability * 100)}%`);
    if (r.context && r.context.fightingMarket) ctxBits.push('⚠️ vs BTC');
    if (ctxBits.length) { out.push(''); out.push(ctxBits.join('  ·  ')); }

    // Plan group
    if (r.plan && r.plan.entry) {
      out.push('');
      out.push(`🎯 Entry  <code>${fmtPrice(r.plan.entry.acceptableLow)} – ${fmtPrice(r.plan.entry.acceptableHigh)}</code>`);
      out.push(`🛑 Stop   <code>${fmtPrice(r.suggestedStop)}</code>`);
      if (r.plan.takeProfits) out.push(`✅ Targets <code>${r.plan.takeProfits.map((t) => fmtPrice(t.level)).join('  ')}</code>`);
    }

    // Evidence group
    const ev = [];
    if (r.edge && r.edge.verdict) ev.push(edgeLabel(r.edge).replace(/^📈 /, '📈 '));
    if (r.expiresInMin) ev.push(`⏳ ~${r.expiresInMin}m`);
    if (ev.length) { out.push(''); out.push(ev.join('  ·  ')); }
    const st = structureBits(r.structure);
    if (st) out.push(`🧱 <i>${escapeHtml(st)}</i>`);

    if (r.explanation) { out.push(''); out.push(`💬 <i>${escapeHtml(r.explanation)}</i>`); }
    return out;
  }

  // Fallback (engine disabled)
  const ctx = r.counterTrend ? ' ⚠️ counter-trend' : r.withTrend ? ' · with-trend' : '';
  out.push(`${icon} <b>${sym}</b>  <code>${fmtPrice(r.lastPrice)}</code>  —  <b>${r.score}</b>/100 ${escapeHtml(r.direction)}${ctx}`);
  for (const s of r.signals || []) out.push(`   ${s.direction === 'bullish' ? '↑' : s.direction === 'bearish' ? '↓' : '•'} ${escapeHtml(s.label)}`);
  if (r.suggestedStop != null) out.push(`   🛑 stop ~<code>${fmtPrice(r.suggestedStop)}</code>`);
  return out;
}

/**
 * Inline keyboard: per-setup action row (Size link + Backtest/Edge buttons) and
 * a footer (Rescan / Market). Callback buttons carry a command string the
 * webhook re-runs. Telegram caps callback_data at 64 bytes — the strings fit.
 */
function scanKeyboard(out, { minScore = 0, limit = 4 } = {}) {
  const base = process.env.APP_BASE_URL ? process.env.APP_BASE_URL.replace(/\/$/, '') : null;
  const shown = out.results.filter((r) => r.score >= minScore && r.count > 0 && r.direction !== 'neutral').slice(0, limit);
  const rows = [];
  for (const r of shown) {
    const disp = toDisplaySymbol(r.symbol);
    const row = [];
    if (base) {
      const side = r.direction === 'bearish' ? 'short' : 'long';
      let url = `${base}/?symbol=${encodeURIComponent(r.symbol)}&side=${side}&entry=${r.lastPrice}`;
      if (r.suggestedStop != null) url += `&stop=${r.suggestedStop}`;
      row.push({ text: `📐 ${disp}`, url });
    }
    row.push({ text: '📊 Backtest', callback_data: `/backtest ${r.symbol} ${out.interval}` });
    row.push({ text: '🎯 Edge', callback_data: `/edge ${r.symbol} ${out.interval}` });
    rows.push(row);
  }
  // Timeframe switcher — re-scan the same symbols on a tapped timeframe (falls
  // back to the chat watchlist if the symbol list is too long for callback_data).
  const syms = shown.map((r) => r.symbol).join(' ');
  const scanPrefix = `/scan ${syms}`.length <= 52 && syms ? `/scan ${syms}` : '/scan';
  rows.push(timeframeRow(scanPrefix));

  rows.push([
    { text: '🔄 Rescan', callback_data: `/scan ${out.interval}`.trim() },
    { text: '🌍 Market', callback_data: '/market' },
  ]);
  return { inline_keyboard: rows };
}

// Friendly timeframe labels; parseInterval understands these aliases.
const TF_BUTTONS = ['5m', '15m', '30m', '1h', '4h', '1d'];

/** A row of timeframe buttons that append the label to a command prefix. */
function timeframeRow(prefix) {
  return TF_BUTTONS.map((label) => ({ text: label, callback_data: `${prefix} ${label}`.trim() }));
}

/** Quick-action menu shown on /start and /help. */
function mainMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '📡 Scan', callback_data: '/scan' }, { text: '🏆 Top setups', callback_data: '/top' }],
      [{ text: '🌍 Market', callback_data: '/market' }, { text: '⭐ Watchlist', callback_data: '/watchlist' }],
      [{ text: '❓ Help', callback_data: '/help' }],
    ],
  };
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

module.exports = { runAlerts, formatScanMessage, scanKeyboard, mainMenuKeyboard, timeframeRow };
