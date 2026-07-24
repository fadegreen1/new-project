'use strict';

const express = require('express');
const router = express.Router();
const JournalEntry = require('../models/JournalEntry');
const { computeReview } = require('../lib/journalStats');
const { isDbReady } = require('../config/db');

// GET /journal — list + link to review
router.get('/', async (req, res) => {
  if (!isDbReady()) {
    return res.render('journal/unavailable', { title: 'Trade Journal' });
  }
  const entries = await JournalEntry.find().sort({ date: -1, createdAt: -1 }).lean();
  res.render('journal/list', { title: 'Trade Journal', entries });
});

// GET /journal/new — create form (optionally prefilled from the calculator)
router.get('/new', (req, res) => {
  if (!isDbReady()) return res.render('journal/unavailable', { title: 'Trade Journal' });
  res.render('journal/form', { title: 'New Trade', entry: null, prefill: req.query || {} });
});

// GET /journal/review — aggregated review
router.get('/review', async (req, res) => {
  if (!isDbReady()) return res.render('journal/unavailable', { title: 'Trade Journal' });
  const entries = await JournalEntry.find().lean();
  res.render('journal/review', { title: 'Journal Review', review: computeReview(entries) });
});

// GET /journal/:id/edit — edit form
router.get('/:id/edit', async (req, res) => {
  if (!isDbReady()) return res.render('journal/unavailable', { title: 'Trade Journal' });
  const entry = await JournalEntry.findById(req.params.id).lean();
  if (!entry) return res.status(404).render('journal/unavailable', { title: 'Trade Journal' });
  res.render('journal/form', { title: 'Edit Trade', entry, prefill: {} });
});

module.exports = router;
