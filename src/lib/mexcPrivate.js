'use strict';

const crypto = require('crypto');

/**
 * MEXC futures (contract) PRIVATE client — READ-ONLY.
 *
 * This module only ever issues GET requests to account/position/history
 * endpoints. It contains NO code that can place, modify, or cancel an order.
 * Use an API key with VIEW-ONLY permissions.
 *
 * Auth (MEXC contract API): three headers — ApiKey, Request-Time (ms), and
 * Signature = HMAC_SHA256(accessKey + reqTime + paramString, secret) as hex.
 * For GET requests, paramString is the query string built from the request
 * parameters sorted by key. Credentials come from env vars and never leave the
 * server, are never logged, and are never sent to the browser.
 */

const BASE = process.env.MEXC_CONTRACT_BASE_URL || 'https://contract.mexc.com';

function creds(override) {
  if (override && override.key && override.secret) {
    return { key: override.key, secret: override.secret, configured: true };
  }
  const key = process.env.MEXC_API_KEY;
  const secret = process.env.MEXC_API_SECRET;
  return { key, secret, configured: Boolean(key && secret) };
}

function isConfigured() {
  return creds().configured;
}

/** Build the canonical parameter string: sorted `key=value&key2=value2`. */
function buildParamString(params = {}) {
  const keys = Object.keys(params).filter((k) => params[k] !== undefined && params[k] !== null).sort();
  return keys.map((k) => `${k}=${params[k]}`).join('&');
}

/** Compute the MEXC contract-API signature. Exposed for unit testing. */
function sign(secret, accessKey, reqTime, paramString) {
  return crypto.createHmac('sha256', secret).update(accessKey + reqTime + paramString).digest('hex');
}

/**
 * Perform a signed GET against a private contract endpoint.
 * @returns {Promise<any>} the endpoint's `data` payload
 */
async function privateGet(path, params = {}, { timeoutMs = 10000, override } = {}) {
  const { key, secret, configured } = creds(override);
  if (!configured) throw notConfigured();

  const reqTime = Date.now().toString();
  const paramString = buildParamString(params);
  const signature = sign(secret, key, reqTime, paramString);
  const url = BASE + path + (paramString ? `?${paramString}` : '');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        ApiKey: key,
        'Request-Time': reqTime,
        Signature: signature,
        'Content-Type': 'application/json',
      },
    });
  } catch (e) {
    throw upstream(`could not reach MEXC private endpoint: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }

  let body;
  try {
    body = await res.json();
  } catch {
    throw upstream(`MEXC private endpoint returned non-JSON (HTTP ${res.status})`);
  }

  // MEXC wraps responses as { success, code, data, message }. A signature or
  // permission problem surfaces here — surface it clearly, never guess.
  if (body && body.success === false) {
    throw upstream(
      `MEXC rejected the request (code ${body.code}): ${body.message || 'no message'}. ` +
        'If this mentions signature/permission, the API key, its permissions, or the ' +
        'signing needs attention — futures API access is also restricted on some accounts.'
    );
  }
  if (!res.ok) {
    throw upstream(`MEXC responded HTTP ${res.status}`);
  }
  return body.data;
}

/**
 * Read account assets and return the USDT wallet summary.
 * Endpoint: GET /api/v1/private/account/assets (read-only).
 */
async function getUsdtBalance(override) {
  const data = await privateGet('/api/v1/private/account/assets', {}, { override });
  const list = Array.isArray(data) ? data : [data];
  const usdt = list.find((a) => a && String(a.currency).toUpperCase() === 'USDT');
  if (!usdt) throw upstream('No USDT balance found on the account.');
  return {
    currency: 'USDT',
    equity: num(usdt.equity),
    availableBalance: num(usdt.availableBalance),
    cashBalance: num(usdt.cashBalance),
    frozenBalance: num(usdt.frozenBalance),
    unrealized: num(usdt.unrealized),
  };
}

function num(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function notConfigured() {
  const e = new Error(
    'MEXC account is not connected. Set MEXC_API_KEY and MEXC_API_SECRET (view-only) ' +
      'as environment variables to enable account features.'
  );
  e.code = 'NOT_CONFIGURED';
  return e;
}
function upstream(msg) {
  const e = new Error(msg);
  e.code = 'MEXC_PRIVATE_ERROR';
  return e;
}

module.exports = { isConfigured, sign, buildParamString, privateGet, getUsdtBalance, BASE };
