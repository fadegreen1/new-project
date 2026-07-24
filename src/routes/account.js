'use strict';

const express = require('express');
const router = express.Router();
const { isConfigured, getUsdtBalance } = require('../lib/mexcPrivate');

/**
 * Read-only MEXC account endpoints. These never expose the API key/secret to
 * the client — only the derived data (or a clear error).
 */

// GET /api/account/status — is an API key configured? (no secrets returned)
router.get('/status', (req, res) => {
  res.json({ ok: true, configured: isConfigured() });
});

// GET /api/account/balance — USDT wallet summary from MEXC (read-only)
router.get('/balance', async (req, res) => {
  try {
    const balance = await getUsdtBalance();
    res.json({ ok: true, balance });
  } catch (err) {
    const status = err.code === 'NOT_CONFIGURED' ? 400 : 502;
    res.status(status).json({ ok: false, code: err.code || 'ERROR', error: err.message });
  }
});

module.exports = router;
