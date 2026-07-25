'use strict';

// Load .env if present (Node >= 20.12). Optional — env may be set externally.
try {
  if (typeof process.loadEnvFile === 'function') process.loadEnvFile();
} catch {
  /* no .env file — fine, use process.env as-is */
}

const path = require('path');
const express = require('express');
const { connectDb, dbState } = require('./src/config/db');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Display helper for templates: show symbols as BTC/USDT (API uses BTC_USDT).
app.locals.disp = require('./src/lib/symbol').toDisplaySymbol;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/static', express.static(path.join(__dirname, 'public')));

// --- Pages ---
app.get('/', (req, res) => {
  res.render('index', { title: 'MEXC Perps Risk Toolkit', q: req.query || {} });
});
app.get('/scanner', (req, res) => {
  res.render('scanner', { title: 'Market Scanner' });
});
app.get('/backtest', (req, res) => {
  res.render('backtest', { title: 'Backtest' });
});

// --- API ---
app.use('/api', require('./src/routes/calc'));
app.use('/api/account', require('./src/routes/account'));
app.use('/api/scan', require('./src/routes/scan'));
app.use('/api/backtest', require('./src/routes/backtest'));
app.use('/api/telegram', require('./src/routes/telegram'));
app.use('/api/journal', require('./src/routes/journalApi'));
app.use('/journal', require('./src/routes/journalPages'));

app.get('/favicon.ico', (req, res) => res.sendStatus(204));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, db: dbState(), readOnly: true });
});

// 404
app.use((req, res) => {
  res.status(404).json({ ok: false, error: 'Not found' });
});

const PORT = process.env.PORT || 3000;

// Optional built-in scheduler: scan and push Telegram alerts on a timer, with
// no external pinger. It only runs while the process is awake, so on a sleeping
// free-tier service it covers the times the app is up; for true 24/7 coverage
// the service must stay awake (paid tier) or be woken periodically.
function startScheduler() {
  const ms = Number(process.env.SCAN_INTERVAL_MS) || 0;
  if (!(ms >= 60000)) return; // disabled unless set to >= 60s
  const { runAlerts } = require('./src/services/alertService');
  let running = false;
  const tick = async () => {
    if (running) return; // never overlap runs
    running = true;
    try {
      const s = await runAlerts({});
      if (s.sent) console.log(`[scheduler] pushed ${s.newSignals} new signal(s)`);
    } catch (e) {
      console.warn(`[scheduler] scan failed: ${e.message}`);
    } finally {
      running = false;
    }
  };
  setInterval(tick, ms);
  console.log(`[scheduler] enabled — scanning every ${Math.round(ms / 1000)}s`);
}

async function start() {
  await connectDb(); // non-fatal if it fails; app runs degraded
  app.listen(PORT, () => {
    console.log(`MEXC Perps Risk Toolkit (READ-ONLY) listening on http://localhost:${PORT}`);
    console.log('This tool never places, modifies, or cancels orders.');
    startScheduler();
    // Register the bot's "/" command menu (best-effort).
    try { require('./src/routes/telegram').registerCommands(); } catch { /* ignore */ }
  });
}

if (require.main === module) start();

module.exports = app;
