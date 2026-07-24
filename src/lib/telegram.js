'use strict';

/**
 * Minimal Telegram Bot API client — send-only plus webhook handling live in the
 * route. Read-only with respect to trading: Telegram is used purely to notify
 * and to accept lookup commands. Configure with TELEGRAM_BOT_TOKEN.
 */

function token() {
  return process.env.TELEGRAM_BOT_TOKEN;
}

function isConfigured() {
  return Boolean(token());
}

/** Default chat that scheduled alerts are pushed to. */
function defaultChatId() {
  return process.env.TELEGRAM_CHAT_ID || null;
}

async function sendMessage(chatId, text, { parseMode, timeoutMs = 8000 } = {}) {
  if (!isConfigured()) throw notConfigured();
  if (!chatId) throw new Error('chatId is required to send a Telegram message');

  const url = `https://api.telegram.org/bot${token()}/sendMessage`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: parseMode,
        disable_web_page_preview: true,
      }),
    });
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!body.ok) {
    throw new Error(`Telegram sendMessage failed: ${body.description || res.status}`);
  }
  return body.result;
}

function notConfigured() {
  const e = new Error('Telegram is not configured (set TELEGRAM_BOT_TOKEN).');
  e.code = 'NOT_CONFIGURED';
  return e;
}

module.exports = { isConfigured, defaultChatId, sendMessage };
