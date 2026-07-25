'use strict';

const express = require('express');
const router = express.Router();
const JournalEntry = require('../models/JournalEntry');
const { computeReview } = require('../lib/journalStats');
const { estimatePnl } = require('../lib/tradeMath');
const { toApiSymbol } = require('../lib/symbol');
const { isDbReady } = require('../config/db');

// Every journal endpoint needs the database. Fail clearly if it's down.
router.use((req, res, next) => {
  if (!isDbReady()) {
    return res.status(503).json({
      ok: false,
      error:
        'Trade journal is unavailable because MongoDB is not connected. ' +
        'Set MONGODB_URI and ensure the database is reachable.',
    });
  }
  next();
});

// GET /api/journal/review — aggregated performance (must precede :id route)
router.get('/review', async (req, res) => {
  try {
    const entries = await JournalEntry.find().lean();
    res.json({ ok: true, review: computeReview(entries) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/journal — list entries (newest first)
router.get('/', async (req, res) => {
  try {
    const entries = await JournalEntry.find().sort({ date: -1, createdAt: -1 }).lean();
    res.json({ ok: true, entries });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/journal/:id
router.get('/:id', async (req, res) => {
  try {
    const entry = await JournalEntry.findById(req.params.id).lean();
    if (!entry) return res.status(404).json({ ok: false, error: 'Entry not found' });
    res.json({ ok: true, entry });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// POST /api/journal — create
router.post('/', async (req, res) => {
  try {
    const entry = await JournalEntry.create(sanitize(req.body));
    res.status(201).json({ ok: true, entry });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// PUT /api/journal/:id — update
router.put('/:id', async (req, res) => {
  try {
    const entry = await JournalEntry.findByIdAndUpdate(req.params.id, sanitize(req.body), {
      new: true,
      runValidators: true,
    });
    if (!entry) return res.status(404).json({ ok: false, error: 'Entry not found' });
    res.json({ ok: true, entry });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// DELETE /api/journal/:id
router.delete('/:id', async (req, res) => {
  try {
    const entry = await JournalEntry.findByIdAndDelete(req.params.id);
    if (!entry) return res.status(404).json({ ok: false, error: 'Entry not found' });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Whitelist writable fields; coerce types. Never trust the client shape.
function sanitize(b) {
  const out = {};
  const numFields = ['entry', 'stop', 'size', 'leverage', 'exit', 'pnl', 'plannedRR'];
  const strFields = ['symbol', 'side', 'setupName', 'convictionSource', 'emotionalState', 'notes'];

  if (b.date != null && b.date !== '') out.date = new Date(b.date);
  for (const f of numFields) {
    if (b[f] === '' || b[f] == null) {
      if (['exit', 'pnl', 'plannedRR'].includes(f)) out[f] = null;
    } else {
      out[f] = Number(b[f]);
    }
  }
  for (const f of strFields) {
    if (b[f] != null) out[f] = String(b[f]);
  }
  if (out.symbol) out.symbol = toApiSymbol(out.symbol); // store in API form (underscore)
  if (b.followedPlan != null && b.followedPlan !== '') {
    out.followedPlan = b.followedPlan === true || b.followedPlan === 'true' || b.followedPlan === 'on';
  }

  // Convenience: if the trade is closed (exit present) but PnL was left blank,
  // compute it so the user never has to do the arithmetic. An explicitly typed
  // PnL always wins.
  if (out.exit != null && out.pnl == null) {
    const derived = estimatePnl({ entry: out.entry, exit: out.exit, size: out.size, side: out.side });
    if (derived != null) out.pnl = derived;
  }
  return out;
}

module.exports = router;
