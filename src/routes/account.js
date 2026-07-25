'use strict';

const express = require('express');
const router = express.Router();
const { isConfigured, getUsdtBalance } = require('../lib/mexcPrivate');

/**
 * Read-only MEXC account endpoints for the WEB app.
 *
 * PRIVACY: the web app has no per-user login, so a server-wide key would expose
 * the owner's balance to everyone. This feature is therefore OFF by default and
 * only turns on when WEB_ACCOUNT_ENABLED=true (single-user/private deployments).
 * For multi-user, per-user balances live in the Telegram bot (/balance), keyed
 * by each user's chat id.
 */
const WEB_ACCOUNT_ENABLED = process.env.WEB_ACCOUNT_ENABLED === 'true';

// GET /api/account/status — is the web balance feature available? (no secrets)
router.get('/status', (req, res) => {
  res.json({ ok: true, configured: WEB_ACCOUNT_ENABLED && isConfigured() });
});

// GET /api/account/balance — USDT wallet summary (only when explicitly enabled)
router.get('/balance', async (req, res) => {
  if (!WEB_ACCOUNT_ENABLED) {
    return res.status(403).json({
      ok: false,
      code: 'DISABLED',
      error: 'Web balance is disabled to keep balances private. Use the Telegram bot /balance (per-user, encrypted).',
    });
  }
  try {
    const balance = await getUsdtBalance();
    res.json({ ok: true, balance });
  } catch (err) {
    const status = err.code === 'NOT_CONFIGURED' ? 400 : 502;
    res.status(status).json({ ok: false, code: err.code || 'ERROR', error: err.message });
  }
});

module.exports = router;
