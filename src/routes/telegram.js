'use strict';

const express = require('express');
const router = express.Router();
const telegram = require('../lib/telegram');
const { escapeHtml } = require('../lib/telegram');
const { fetchTicker, fetchFundingRate } = require('../lib/mexcClient');
const { classifyFunding } = require('../lib/positioning');
const { toApiSymbol, toDisplaySymbol } = require('../lib/symbol');
const { scanWatchlist } = require('../services/scanService');
const { runAlerts, formatScanMessage, scanKeyboard, mainMenuKeyboard, timeframeRow } = require('../services/alertService');
const watchlist = require('../services/watchlistService');
const { runBacktest } = require('../services/backtestService');
const { getEdge } = require('../services/edgeService');
const { riskOfRuin, suggestRisk } = require('../lib/riskOfRuin');
const { getFearGreed } = require('../services/marketDataService');
const { fetchKlines } = require('../lib/mexcClient');
const { computeRegime } = require('../lib/setup');
const { getMatrix } = require('../services/mtfService');
const { getCorrelations } = require('../services/correlationService');
const { getUsdtBalance } = require('../lib/mexcPrivate');
const userKeys = require('../services/userKeyService');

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

const WELCOME = [
  '👋 <b>Welcome to your MEXC Risk Scanner</b>',
  '',
  'I hunt for high-quality <b>setups</b> — each one scored, graded A+–D, and explained in plain English. I read the market only; I never place trades. You decide, size it, and log it.',
  '',
  'Tap a button below to start, or type /help for the full menu.',
].join('\n');

// The "/" command menu Telegram shows (registered on startup via setMyCommands).
const BOT_COMMANDS = [
  { command: 'scan', description: 'Scan your watchlist for setups' },
  { command: 'top', description: 'Best-scoring setups only' },
  { command: 'watch', description: 'Add a coin to your watchlist' },
  { command: 'unwatch', description: 'Remove a coin' },
  { command: 'watchlist', description: 'Show your watchlist' },
  { command: 'price', description: 'Live price' },
  { command: 'funding', description: 'Funding & positioning' },
  { command: 'backtest', description: 'Historical stats + Monte Carlo' },
  { command: 'edge', description: 'Does it have a real edge?' },
  { command: 'risk', description: 'Risk of ruin & safer risk %' },
  { command: 'mtf', description: 'Multi-timeframe alignment' },
  { command: 'corr', description: 'Correlation to BTC/ETH/SOL' },
  { command: 'market', description: 'Fear & Greed + BTC trend' },
  { command: 'help', description: 'Show all commands' },
];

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
  '/risk SYMBOL <i>[tf]</i> — risk of ruin &amp; safer risk %',
  '/mtf SYMBOL — multi-timeframe alignment',
  '/corr SYMBOL — correlation to BTC/ETH/SOL',
  '/market — Fear &amp; Greed + BTC trend',
  '',
  '<i>Timeframes: 5m 15m 30m 1h 4h 1d — add one to /scan or /top, e.g. <code>/scan SOL/USDT 1h</code></i>',
  '',
  '/id — your chat id · /help — this menu',
  '',
  '<i>Setups, not predictions.</i>',
].join('\n');

const CONNECT_GUIDE = [
  '🔐 <b>Connect your MEXC account — read-only</b>',
  '',
  "I'll show <b>your</b> balance in the bot. It's encrypted, and only you ever see it. First make a <b>view-only</b> key — about 2 minutes:",
  '',
  '<b>1.</b> On MEXC, open <b>Account → API Management</b> (button below).',
  '<b>2.</b> Tap <b>Create API Key</b>.',
  '<b>3.</b> Permissions: tick <b>only</b> read / view. Leave <b>Trade</b> and <b>Withdraw</b> OFF. ⚠️ This is the important part.',
  '<b>4.</b> If it asks to bind an IP, you can leave it unrestricted for now.',
  '<b>5.</b> Copy your <b>Access Key</b> and <b>Secret Key</b>.',
  '',
  'Then send me:',
  '<code>/connect YOUR_KEY YOUR_SECRET</code>',
  '',
  "🛡️ I delete your message the instant I read it and store the key encrypted. Remove it anytime with /disconnect.",
].join('\n');

const CONNECT_GUIDE_KB = {
  inline_keyboard: [
    [{ text: '🔗 Open MEXC API Management', url: 'https://www.mexc.com/user/openapi' }],
    [{ text: '❓ Why view-only?', callback_data: '/whyviewonly' }],
  ],
};

function getHelp() {
  return HELP + (userKeys.isEnabled()
    ? '\n\n<b>💰 Account</b> (read-only, encrypted)\n/connect KEY SECRET · /balance · /disconnect'
    : '');
}

/**
 * POST /api/telegram/webhook — receives Telegram updates (messages and inline
 * button taps). The incoming webhook also wakes a sleeping free-tier app.
 */
router.post('/webhook', async (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.get('X-Telegram-Bot-Api-Secret-Token') !== secret) return res.sendStatus(401);
  if (!telegram.isConfigured()) return res.sendStatus(200);

  // Inline button taps: the callback_data is a command string we re-run.
  const cq = req.body && req.body.callback_query;
  if (cq) {
    telegram.answerCallback(cq.id);
    const cChat = cq.message && cq.message.chat && cq.message.chat.id;
    if (cChat && cq.data) {
      try { await handleCommand(String(cq.data), cChat); }
      catch (err) { try { await telegram.sendMessage(cChat, '⚠️ ' + escapeHtml(err.message), { parseMode: 'HTML' }); } catch { /* ignore */ } }
    }
    return res.sendStatus(200);
  }

  const msg = req.body && req.body.message;
  const chatId = msg && msg.chat && msg.chat.id;
  const text = (msg && msg.text ? String(msg.text) : '').trim();
  if (!chatId || !text) return res.sendStatus(200);

  try {
    await handleCommand(text, chatId, { messageId: msg.message_id });
  } catch (err) {
    try { await telegram.sendMessage(chatId, '⚠️ ' + escapeHtml(err.message), { parseMode: 'HTML' }); } catch { /* ignore */ }
  }
  res.sendStatus(200);
});

/** Action buttons for a single symbol (Scan / Backtest / Edge / MTF / Size). */
function symbolKeyboard(sym) {
  const base = process.env.APP_BASE_URL ? process.env.APP_BASE_URL.replace(/\/$/, '') : null;
  const rows = [
    [{ text: '📡 Scan', callback_data: `/scan ${sym}` }, { text: '📊 Backtest', callback_data: `/backtest ${sym}` }],
    [{ text: '🎯 Edge', callback_data: `/edge ${sym}` }, { text: '📈 MTF', callback_data: `/mtf ${sym}` }],
    timeframeRow(`/scan ${sym}`), // one-tap: scan this symbol on any timeframe
  ];
  if (base) rows.push([{ text: '📐 Size on calculator', url: `${base}/?symbol=${encodeURIComponent(sym)}` }]);
  return { inline_keyboard: rows };
}

async function handleCommand(text, chatId, meta = {}) {
  const parts = text.split(/\s+/);
  const cmd = parts[0].toLowerCase().replace(/@.*$/, '');
  const args = parts.slice(1);
  const send = (t, extra) => telegram.sendMessage(chatId, t, { parseMode: 'HTML', ...(extra || {}) });

  if (cmd === '/start') {
    return send(`${WELCOME}\n\n<i>Your chat id:</i> <code>${chatId}</code>`, { replyMarkup: mainMenuKeyboard() });
  }
  if (cmd === '/help') {
    return send(getHelp(), { replyMarkup: mainMenuKeyboard() });
  }
  if (cmd === '/id') {
    return send(`Your chat id: <code>${chatId}</code>\n<i>(Set TELEGRAM_CHAT_ID to this for scheduled alerts.)</i>`);
  }

  if (cmd === '/price') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const t = await fetchTicker(sym);
    return send(`💵 <b>${escapeHtml(toDisplaySymbol(sym))}</b>\n\nLast  <code>${t.lastPrice}</code>` + (t.markPrice != null ? `\nMark  <code>${t.markPrice}</code>` : ''), { replyMarkup: symbolKeyboard(sym) });
  }

  if (cmd === '/funding') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const [f, tk] = await Promise.all([fetchFundingRate(sym).catch(() => null), fetchTicker(sym).catch(() => null)]);
    if (!f || f.fundingRate == null) return send(`No funding data for <b>${escapeHtml(toDisplaySymbol(sym))}</b>.`);
    const c = classifyFunding(f.fundingRate);
    return send(`💸 <b>${escapeHtml(toDisplaySymbol(sym))}</b> — funding\n\n<code>${(f.fundingRate * 100).toFixed(4)}%</code>  ·  ${escapeHtml(c.state)} crowded (${escapeHtml(c.level)})`
      + (tk && tk.openInterest != null ? `\nOpen interest: <code>${tk.openInterest}</code>` : ''), { replyMarkup: symbolKeyboard(sym) });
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
    const mc = r.monteCarlo
      ? `\n\n<i>Monte Carlo (${r.monteCarlo.sims} sims):</i>\nRobustness <b>${r.monteCarlo.robustnessPct}%</b> positive · expectancy ${r.monteCarlo.expectancyP5} to ${r.monteCarlo.expectancyP95}R (90% band) · worst drawdown ${r.monteCarlo.worstDrawdownR}R`
      : '';
    return send(`📊 <b>${escapeHtml(toDisplaySymbol(sym))}</b> backtest · ${tf} · ${r.bars} candles\n\nTrades <b>${s.count}</b> · win <b>${Math.round((s.winRate || 0) * 100)}%</b> · expectancy <b>${s.avgR >= 0 ? '+' : ''}${s.avgR}R</b>\n\n<i>By score band:</i>\n${escapeHtml(bands) || '—'}${mc}\n\n<i>Past data only — not a prediction.</i>`,
      { replyMarkup: { inline_keyboard: [timeframeRow(`/backtest ${sym}`), [{ text: '🎯 Edge', callback_data: `/edge ${sym} ${tf}` }, { text: '📡 Scan', callback_data: `/scan ${sym} ${tf}` }]] } });
  }

  if (cmd === '/edge') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const tf = (args[1] ? parseInterval(args[1]) : null) || 'Min60';
    const e = await getEdge(sym, tf);
    const disp = toDisplaySymbol(sym);
    const edgeKb = { replyMarkup: { inline_keyboard: [
      timeframeRow(`/edge ${sym}`),
      [{ text: '📊 Backtest', callback_data: `/backtest ${sym} ${tf}` }, { text: '📡 Scan', callback_data: `/scan ${sym} ${tf}` }],
    ] } };
    if (e.verdict === 'unknown') return send(`🎯 <b>${escapeHtml(disp)}</b> edge (${tf}): couldn't compute (${escapeHtml(e.error || 'no data')}).`, edgeKb);
    const mark = e.verdict === 'positive' ? '✅ positive' : e.verdict === 'negative' ? '⚠️ negative' : 'unproven (little data)';
    return send(`🎯 <b>${escapeHtml(disp)}</b> edge · ${tf}\n\nVerdict: <b>${mark}</b>\n${e.count} trades · win ${Math.round((e.winRate || 0) * 100)}% · expectancy ${e.avgR != null ? (e.avgR >= 0 ? '+' : '') + e.avgR + 'R' : '—'}\n\n<i>Alerts skip setups whose edge is proven negative.</i>`, edgeKb);
  }

  if (cmd === '/risk') {
    // Manual form: /risk 55 1.5 2  (winRate% payoffRatio risk%)
    if (args.length >= 2 && /^\d+(\.\d+)?$/.test(args[0]) && !/[/_]/.test(args[0])) {
      const wr = Number(args[0]) / 100;
      const payoff = Number(args[1]);
      const risk = (Number(args[2]) || 1) / 100;
      const ror = riskOfRuin({ winRate: wr, payoffRatio: payoff, riskFraction: risk });
      const sug = suggestRisk({ winRate: wr, payoffRatio: payoff });
      return send(riskMsg('your inputs', wr, payoff, risk * 100, ror, sug));
    }
    // Symbol form: derive from the backtest.
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    const tf = (args[1] ? parseInterval(args[1]) : null) || 'Min60';
    const bt = await runBacktest(sym, { interval: tf });
    const s = bt.summary;
    if (!s.count || s.winRate == null) return send(`<b>${escapeHtml(toDisplaySymbol(sym))}</b> risk (${tf}): not enough backtest data.`);
    const wr = s.winRate;
    const payoff = Math.max(0.1, (s.avgR + (1 - wr)) / Math.max(0.01, wr)); // implied avg win in R (loss≈1R)
    const risk = 0.01;
    const ror = riskOfRuin({ winRate: wr, payoffRatio: payoff, riskFraction: risk });
    const sug = suggestRisk({ winRate: wr, payoffRatio: payoff });
    return send(`<b>${escapeHtml(toDisplaySymbol(sym))}</b> · ${tf} · ${s.count} backtested trades\n` + riskMsg(null, wr, payoff, 1, ror, sug));
  }

  if (cmd === '/mtf') {
    const sym = toApiSymbol(args[0] || 'BTC_USDT');
    // Direction: explicit arg, else infer from the 1h trend.
    let direction = args[1] === 'short' ? 'bearish' : args[1] === 'long' ? 'bullish' : null;
    if (!direction) {
      const r = await fetchKlines(sym, { interval: 'Min60' }).then((c) => computeRegime(c)).catch(() => 'range');
      direction = r === 'downtrend' ? 'bearish' : 'bullish';
    }
    const m = await getMatrix(sym, direction);
    const tfLabel = { Min5: '5m', Min15: '15m', Min30: '30m', Min60: '1h', Hour4: '4h', Day1: '1D' };
    const icon = (t) => (t === 'up' ? '🟢 up' : t === 'down' ? '🔴 down' : t === 'range' ? '⚪️ range' : '– n/a');
    const grid = m.rows.map((r) => `${(tfLabel[r.tf] || r.tf).padEnd(3)}  ${icon(r.trend)}`).join('\n');
    return send(`📈 <b>${escapeHtml(toDisplaySymbol(sym))}</b> · multi-timeframe (${direction})\n\nAlignment: <b>${m.alignmentPct}%</b> (${m.agree}/${m.total})\n\n${grid}\n\n` +
      (m.strongest ? `Strongest: ${tfLabel[m.strongest]}` : '') + (m.weakest ? ` · Weakest: ${tfLabel[m.weakest]}` : ''),
      { replyMarkup: { inline_keyboard: [
        [{ text: '🟢 Long', callback_data: `/mtf ${sym} long` }, { text: '🔴 Short', callback_data: `/mtf ${sym} short` }],
        timeframeRow(`/scan ${sym}`),
        [{ text: '📊 Backtest', callback_data: `/backtest ${sym}` }, { text: '🎯 Edge', callback_data: `/edge ${sym}` }],
      ] } });
  }

  if (cmd === '/corr') {
    const sym = toApiSymbol(args[0] || 'ETH_USDT');
    const tf = (args[1] ? parseInterval(args[1]) : null) || 'Min60';
    const c = await getCorrelations(sym, tf);
    const rows = c.correlations.map((x) => `${x.asset}: <b>${x.corr == null ? '—' : x.corr}</b>${x.corr != null && Math.abs(x.corr) >= 0.8 ? ' ⚠️' : ''}`).join('\n');
    return send(`<b>${escapeHtml(toDisplaySymbol(sym))}</b> correlation · ${tf}\n${rows}\n\n<i>High correlation means the trade really depends on that asset.</i>`);
  }

  if (cmd === '/market') {
    const [fg, btc] = await Promise.all([
      getFearGreed().catch(() => null),
      fetchKlines('BTC_USDT', { interval: 'Min60' }).then((c) => computeRegime(c)).catch(() => null),
    ]);
    const lines = ['<b>🌍 Market context</b>'];
    if (fg) lines.push(`Fear &amp; Greed: <b>${fg.value}</b> — ${escapeHtml(fg.classification)}${fg.stale ? ' <i>(cached)</i>' : ''}`);
    else lines.push('Fear &amp; Greed: unavailable');
    if (btc) lines.push(`BTC 1h trend: <b>${escapeHtml(btc)}</b>`);
    lines.push('\n<i>Context only — not a trade signal.</i>');
    return send(lines.join('\n'));
  }

  if (cmd === '/connect') {
    // Always wipe the message (it contains the secret), even if we can't store.
    if (meta.messageId) await telegram.deleteMessage(chatId, meta.messageId);
    const reason = userKeys.unavailableReason();
    if (reason) return send('⚠️ ' + escapeHtml(reason));
    if (args.length < 2) {
      return send(CONNECT_GUIDE, { replyMarkup: CONNECT_GUIDE_KB });
    }
    const [apiKey, apiSecret] = args;
    try {
      const bal = await getUsdtBalance({ key: apiKey, secret: apiSecret }); // verify before storing
      await userKeys.connect(chatId, apiKey, apiSecret);
      return send(`✅ <b>Connected</b> — your key is stored encrypted.\n\n💰 Available: <code>${bal.availableBalance}</code> USDT\n\n<i>/balance anytime · /disconnect to remove.</i>`);
    } catch (e) {
      return send('⚠️ Could not connect: ' + escapeHtml(e.message) + '\n\n<i>Double-check it\'s a valid view-only key. Your message was deleted.</i>');
    }
  }

  if (cmd === '/balance') {
    if (!userKeys.isEnabled()) return send('⚠️ ' + escapeHtml(userKeys.unavailableReason() || 'Account features are off.'));
    const creds = await userKeys.get(chatId);
    if (!creds) return send('No MEXC key connected yet.\n\nSend <code>/connect APIKEY APISECRET</code> with a <b>view-only</b> key to see your balance.');
    try {
      const bal = await getUsdtBalance(creds);
      return send(`💰 <b>Your MEXC balance</b>\n\nAvailable: <code>${bal.availableBalance}</code> USDT\nEquity: <code>${bal.equity}</code> USDT`);
    } catch (e) {
      return send('⚠️ Could not fetch balance: ' + escapeHtml(e.message));
    }
  }

  if (cmd === '/disconnect') {
    const removed = await userKeys.disconnect(chatId).catch(() => false);
    return send(removed ? '✅ Your stored key has been deleted.' : 'No key was connected.');
  }

  if (cmd === '/whyviewonly') {
    return send('❓ <b>Why view-only?</b>\n\nA view-only key can <b>read</b> your balance and positions but <b>cannot trade or withdraw</b>. So even in the worst case, nobody could move your funds — the only thing at stake is a balance being read.\n\nThis bot is read-only by design and never needs more than that. When you create the key on MEXC, just leave <b>Trade</b> and <b>Withdraw</b> unticked.', { replyMarkup: CONNECT_GUIDE_KB });
  }

  return send('Unknown command.\n\n' + getHelp());
}

function riskMsg(source, winRate, payoff, riskPct, ror, sug) {
  if (!ror) return 'Could not compute risk of ruin from those inputs.';
  const head = source ? `Based on ${source}:` : '';
  return [
    head,
    `Win rate <b>${Math.round(winRate * 100)}%</b> · payoff <b>${payoff.toFixed(2)}R</b> · risk <b>${riskPct}%</b>`,
    `Risk of ruin (−50%): <b>${ror.riskOfRuinPct}%</b>`,
    `Avg max drawdown: ${ror.avgMaxDrawdownPct}% · worst: ${ror.worstDrawdownPct}%`,
    `Suggested safer risk: <b>${sug}%</b> per trade`,
    '\n<i>Monte-Carlo estimate from historical stats — not a guarantee.</i>',
  ].filter(Boolean).join('\n');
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

// Register the "/" command menu with Telegram (called once on startup).
async function registerCommands() {
  if (!telegram.isConfigured()) return false;
  const list = BOT_COMMANDS.slice();
  if (userKeys.isEnabled()) {
    list.push(
      { command: 'balance', description: 'Your MEXC balance (view-only)' },
      { command: 'connect', description: 'Connect a view-only MEXC key' },
      { command: 'disconnect', description: 'Remove your stored key' }
    );
  }
  return telegram.setMyCommands(list);
}
router.registerCommands = registerCommands;

module.exports = router;
