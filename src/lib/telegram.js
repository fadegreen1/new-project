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

async function sendMessage(chatId, text, { parseMode, replyMarkup, timeoutMs = 8000 } = {}) {
  if (!isConfigured()) throw notConfigured();
  if (!chatId) throw new Error('chatId is required to send a Telegram message');

  const url = `https://api.telegram.org/bot${token()}/sendMessage`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const payload = {
    chat_id: chatId,
    text,
    parse_mode: parseMode,
    disable_web_page_preview: true,
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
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

/** Escape text for Telegram HTML parse mode. */
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

/** Acknowledge a tapped inline button (stops the little spinner). Best-effort. */
async function answerCallback(callbackQueryId, text) {
  if (!isConfigured() || !callbackQueryId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token()}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callbackQueryId, text: text || undefined }),
    });
  } catch { /* ignore */ }
}

/** Delete a message (used to wipe a secret out of the chat). Best-effort. */
async function deleteMessage(chatId, messageId) {
  if (!isConfigured() || !chatId || !messageId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token()}/deleteMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
    });
  } catch { /* ignore */ }
}

/** Register the bot's slash-command menu (the "/" list users see). Best-effort. */
async function setMyCommands(commands) {
  if (!isConfigured()) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token()}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands }),
    });
    return (await res.json().catch(() => ({}))).ok;
  } catch { return false; }
}

function notConfigured() {
  const e = new Error('Telegram is not configured (set TELEGRAM_BOT_TOKEN).');
  e.code = 'NOT_CONFIGURED';
  return e;
}

module.exports = { isConfigured, defaultChatId, sendMessage, escapeHtml, answerCallback, setMyCommands, deleteMessage };
