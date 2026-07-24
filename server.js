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

// --- API ---
app.use('/api', require('./src/routes/calc'));
app.use('/api/account', require('./src/routes/account'));
app.use('/api/scan', require('./src/routes/scan'));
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

async function start() {
  await connectDb(); // non-fatal if it fails; app runs degraded
  app.listen(PORT, () => {
    console.log(`MEXC Perps Risk Toolkit (READ-ONLY) listening on http://localhost:${PORT}`);
    console.log('This tool never places, modifies, or cancels orders.');
  });
}

if (require.main === module) start();

module.exports = app;
