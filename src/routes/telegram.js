'use strict';

const express = require('express');
const router = express.Router();
const telegram = require('../lib/telegram');
const { escapeHtml } = require('../lib/telegram');
const { fetchTicker, fetchFundingRate } = require('../lib/mexcClient');
const { classifyFunding } = require('../lib/positioning');
const { toApiSymbol, toDisplaySymbol } = require('../lib/symbol');
const { scanWatchlist } = require('../services/scanService');
const { runAlerts, formatScanMessage, scanKeyboard } = require('../services/alertService');
const watchlist = require('../services/watchlistService');
const { runBacktest } = require('../services/backtestService');
const { getEdge } = require('../services/edgeService');

const BT_INTERVALS = ['Min15', 'Min30', 'Min60', 'Hour4', 'Day1'];

// Friendly timeframe aliases -> MEXC intervals (also accepts the raw names).
const TF_ALIASES = { '5m': 'Min5', '15m': 'Min15', '30m': 'Min30', '1h': 'Min60', '4h': 'Hour4', '1d': 'Day1' };
const RAW_TF = ['Min5', 'Min15', 'Min30', 'Min60', 'Hour4', 'Day1'];
function parseInterval(tok) {
  if (!tok) return null;
  const t = String(tok).toLowerCase();
  if (TF_ALIASES[t]) return TF_ALIASES[t];
  return RAW_TF.find((r) => r.toLowerCase() === t) || null;
}

const HELP = [
  '<b>MEXC Risk Scanner</b> — read-only. It never trades.',
  '',
  '<b>📡 Scan</b>',
  '/scan <i>[symbols]</i> — scan your watchlist (or ones you list)',
  '/top <i>[n]</i> — the n best setups (default 3)',
  '',
  '<b>⭐ Watchlist</b>',
  '/watch SYMBOL — add (e.g. <code>/watch SOL/USDT</code>)',
  '/unwatch SYMBOL — remove',
  '/watchlist — show yours',
  '',
  '<b>🔎 Lookups</b>',
  '/price SYMBOL — live price',
  '/funding SYMBOL — funding &amp; positioning',
  '/backtest SYMBOL <i>[tf]</i> — full historical stats',
  '/edge SYMBOL <i>[tf]</i> — does it have an edge? (gates alerts)',
  '',
  '<i>Timeframes: 5m 15m 30m 1h 4h 1d — add one to /scan or /top, e.g. <code>/scan SOL/USDT 1h</code></i>',
  '',
  '/id — your chat id · /help — this menu',
  '',
  '<i>Setups, not predictions.</i>',
].join('\n');

/**
 * POST /api/telegram/webhook — receives Telegram updates. The incoming webhook
 * also wakes a sleeping free-tier app, so commands work on demand.
 */
router.post('/webhook', async (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.get('X-Telegram-Bot-Api-Secret-Token') !== secret) return res.sendStatus(401);

  const msg = req.body && req.body.message;
  const chatId = msg && msg.chat && msg.chat.id;
  const text = (msg && msg.text ? String(msg.text) : '').trim();
  if (!chatId || !text || !telegram.isConfigured()) return res.sendStatus(200);

  try {
    await handleCommand(text, chatId);
  } catch (err) {
    try { await telegram.sendMessage(chatId, '⚠️ ' + escapeHtml(err.message), { parseMode: 'HTML' }); } catch { /* ignore */ }
  }
  res.sendStatus(200);
});

async function handleCommand(text, chatId) {
  const parts = text.split(/\s+/);
  const cmd = parts[0].toLowerCase().replace(/@.*$/, '');
  const args = parts.slice(1);
  const send = (t, extra) => telegram.sendMessage(chatId, t, { parseMode: 'HTML', ...(extra || {}) });

  if (cmd === '/start' || cmd === '/help') {
    return send(`${HELP}\n\n<i>Your chat id:</i> <code>${chatId}</code>`);
  }
  if (cmd === '/id') {
    return send(`Your chat id: <code>${chatId}</code>\n<i>(Set TELEGRAM_CHAT_ID to this for scheduled alerts.)</i>`);
  }

  if (cmd === '/price') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const t = await fetchTicker(sym);
    return send(`<b>${escapeHtml(toDisplaySymbol(sym))}</b>\nLast <code>${t.lastPrice}</code>` + (t.markPrice != null ? `\nMark <code>${t.markPrice}</code>` : ''));
  }

  if (cmd === '/funding') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const [f, tk] = await Promise.all([fetchFundingRate(sym).catch(() => null), fetchTicker(sym).catch(() => null)]);
    if (!f || f.fundingRate == null) return send(`No funding data for <b>${escapeHtml(toDisplaySymbol(sym))}</b>.`);
    const c = classifyFunding(f.fundingRate);
    return send(`<b>${escapeHtml(toDisplaySymbol(sym))}</b> — funding\n<code>${(f.fundingRate * 100).toFixed(4)}%</code> · ${escapeHtml(c.state)} crowded (${escapeHtml(c.level)})`
      + (tk && tk.openInterest != null ? `\nOpen interest: <code>${tk.openInterest}</code>` : ''));
  }

  if (cmd === '/watch') {
    const r = await watchlist.add(chatId, args[0]);
    if (!r.ok) return send('⚠️ ' + escapeHtml(r.error));
    return send(`✅ Added <b>${escapeHtml(toDisplaySymbol(toApiSymbol(args[0])))}</b>\nWatchlist: <code>${escapeHtml(r.symbols.map(toDisplaySymbol).join(', ') || 'empty')}</code>`);
  }
  if (cmd === '/unwatch') {
    const r = await watchlist.remove(chatId, args[0]);
    return send(`${r.removed ? '✅ Removed.' : 'Not on your list.'}\nWatchlist: <code>${escapeHtml(r.symbols.map(toDisplaySymbol).join(', ') || 'empty')}</code>`);
  }
  if (cmd === '/watchlist') {
    const s = await watchlist.getSymbols(chatId);
    return send(`Your watchlist: <code>${escapeHtml(s.map(toDisplaySymbol).join(', ') || 'empty (using default)')}</code>`);
  }

  if (cmd === '/scan' || cmd === '/top') {
    let interval = 'Min15';
    const nums = [];
    const symArgs = [];
    for (const a of args) {
      const iv = parseInterval(a);
      if (iv) { interval = iv; continue; }
      if (/^\d+$/.test(a)) { nums.push(a); continue; }
      symArgs.push(toApiSymbol(a));
    }
    const syms = symArgs.length ? symArgs : await watchlist.getEffective(chatId);
    const out = await scanWatchlist(syms, { interval });
    if (cmd === '/top') {
      const n = Math.max(1, Math.min(10, parseInt(nums[0], 10) || 3));
      out.results = out.results.filter((r) => r.count > 0).slice(0, n);
    }
    return send(formatScanMessage(out, { title: cmd === '/top' ? '🏆 Top setups' : '📡 Scan' }), { replyMarkup: scanKeyboard(out) });
  }

  if (cmd === '/backtest') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const tfTok = args[1] ? (parseInterval(args[1]) || (BT_INTERVALS.includes(args[1]) ? args[1] : null)) : null;
    const tf = tfTok || 'Min60';
    const r = await runBacktest(sym, { interval: tf });
    const s = r.summary;
    if (!s.count) return send(`<b>${escapeHtml(toDisplaySymbol(sym))}</b> backtest (${tf}): not enough data or no trades.`);
    const band = (k) => { const a = r.byScoreBand[k]; return a && a.count ? `${k.split(' ')[0]}: ${a.count} trades · ${Math.round((a.winRate || 0) * 100)}% win · ${a.avgR >= 0 ? '+' : ''}${a.avgR}R` : null; };
    const bands = [band('high (70-100)'), band('mid (45-69)'), band('low (0-44)')].filter(Boolean).join('\n');
    return send(`<b>${escapeHtml(toDisplaySymbol(sym))}</b> backtest · ${tf} · ${r.bars} candles\nTrades <b>${s.count}</b> · win <b>${Math.round((s.winRate || 0) * 100)}%</b> · expectancy <b>${s.avgR >= 0 ? '+' : ''}${s.avgR}R</b>\n\n<i>By score band:</i>\n${escapeHtml(bands) || '—'}\n\n<i>Past data only — not a prediction.</i>`);
  }

  if (cmd === '/edge') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const tf = (args[1] ? parseInterval(args[1]) : null) || 'Min60';
    const e = await getEdge(sym, tf);
    const disp = toDisplaySymbol(sym);
    if (e.verdict === 'unknown') return send(`<b>${escapeHtml(disp)}</b> edge (${tf}): couldn't compute (${escapeHtml(e.error || 'no data')}).`);
    const mark = e.verdict === 'positive' ? '✅ positive' : e.verdict === 'negative' ? '⚠️ negative' : 'unproven (little data)';
    return send(`<b>${escapeHtml(disp)}</b> edge · ${tf}\nVerdict: <b>${mark}</b>\n${e.count} trades · win ${Math.round((e.winRate || 0) * 100)}% · expectancy ${e.avgR != null ? (e.avgR >= 0 ? '+' : '') + e.avgR + 'R' : '—'}\n\n<i>Alerts skip setups whose edge is proven negative.</i>`);
  }

  return send('Unknown command.\n\n' + HELP);
}

/**
 * POST/GET /api/telegram/run — trigger a scheduled alert scan (external cron).
 * Protected by CRON_SECRET when set.
 */
async function runHandler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.query.token !== secret) return res.status(401).json({ ok: false, error: 'bad token' });
  try {
    const summary = await runAlerts({});
    res.json({ ok: true, ...summary });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
}
router.get('/run', runHandler);
router.post('/run', runHandler);

module.exports = router;
