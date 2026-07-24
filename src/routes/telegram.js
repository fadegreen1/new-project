'use strict';

const express = require('express');
const router = express.Router();
const telegram = require('../lib/telegram');
const { fetchTicker } = require('../lib/mexcClient');
const { scanWatchlist } = require('../services/scanService');
const { runAlerts, formatScanMessage } = require('../services/alertService');

const HELP = [
  'MEXC Risk Scanner bot — read-only. It never trades.',
  '',
  'Commands:',
  '/scan — scan the watchlist for setups now',
  '/price SYMBOL — live price, e.g. /price BTC_USDT',
  '/id — show your chat id (for alerts setup)',
  '/help — this message',
  '',
  'Setups are not predictions. You decide, size with the calculator, and log it.',
].join('\n');

/**
 * POST /api/telegram/webhook — receives Telegram updates. Because Telegram
 * POSTs here, this request also wakes a sleeping free-tier app, so commands
 * work on demand.
 */
router.post('/webhook', async (req, res) => {
  // Optional shared-secret check (set when registering the webhook).
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.get('X-Telegram-Bot-Api-Secret-Token') !== secret) {
    return res.sendStatus(401);
  }
  // Always 200 quickly so Telegram doesn't retry; do the work, then respond.
  const msg = req.body && req.body.message;
  const chatId = msg && msg.chat && msg.chat.id;
  const text = (msg && msg.text ? String(msg.text) : '').trim();

  if (!chatId || !text) return res.sendStatus(200);
  if (!telegram.isConfigured()) return res.sendStatus(200);

  try {
    await handleCommand(text, chatId);
  } catch (err) {
    try { await telegram.sendMessage(chatId, '⚠ ' + err.message); } catch { /* ignore */ }
  }
  res.sendStatus(200);
});

async function handleCommand(text, chatId) {
  const [cmdRaw, ...args] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, ''); // strip @botname

  if (cmd === '/start' || cmd === '/help' || cmd === '/id') {
    // Include the chat id so it can be copied into TELEGRAM_CHAT_ID for alerts.
    return telegram.sendMessage(chatId, HELP + `\n\nYour chat id: ${chatId}\n(Set TELEGRAM_CHAT_ID to this to receive scheduled alerts.)`);
  }
  if (cmd === '/price') {
    const sym = (args[0] || 'BTC_USDT').toUpperCase();
    const t = await fetchTicker(sym);
    const mark = t.markPrice != null ? `  (mark ${t.markPrice})` : '';
    return telegram.sendMessage(chatId, `${sym}: ${t.lastPrice}${mark}`);
  }
  if (cmd === '/scan') {
    const symbols = args.length ? args.map((s) => s.toUpperCase()) : undefined;
    const out = await scanWatchlist(symbols, { interval: 'Min15' });
    return telegram.sendMessage(chatId, formatScanMessage(out, { title: '📡 Scan' }));
  }
  return telegram.sendMessage(chatId, "Unknown command.\n\n" + HELP);
}

/**
 * POST/GET /api/telegram/run — trigger a scheduled alert scan. This is what an
 * external cron pinger calls every few minutes to wake the app and push new
 * setups. Protected by CRON_SECRET when set.
 */
async function runHandler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.query.token !== secret) {
    return res.status(401).json({ ok: false, error: 'bad token' });
  }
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
