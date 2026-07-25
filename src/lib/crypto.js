'use strict';

const crypto = require('crypto');

/**
 * Authenticated symmetric encryption for storing user API secrets at rest.
 * AES-256-GCM with a key derived (SHA-256) from ENCRYPTION_KEY. The output is
 * base64( iv[12] | tag[16] | ciphertext ). If ENCRYPTION_KEY is unset, encrypt
 * throws — we never store secrets in plaintext.
 */

function key() {
  const k = process.env.ENCRYPTION_KEY;
  if (!k) return null;
  return crypto.createHash('sha256').update(String(k)).digest(); // 32 bytes
}

function isConfigured() {
  return Boolean(key());
}

function encrypt(plain) {
  const k = key();
  if (!k) throw new Error('ENCRYPTION_KEY is not set — cannot store secrets');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

function decrypt(b64) {
  const k = key();
  if (!k) throw new Error('ENCRYPTION_KEY is not set — cannot read secrets');
  const buf = Buffer.from(b64, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', k, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt, isConfigured };
