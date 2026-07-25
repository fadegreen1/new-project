'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.ENCRYPTION_KEY = 'test-encryption-key-please-change';
const { encrypt, decrypt, isConfigured } = require('../src/lib/crypto');

test('isConfigured reflects ENCRYPTION_KEY presence', () => {
  assert.equal(isConfigured(), true);
});

test('encrypt/decrypt round-trips a secret', () => {
  const secret = 'mx0aBcDeF1234567_SECRET';
  const enc = encrypt(secret);
  assert.notEqual(enc, secret); // not plaintext
  assert.equal(decrypt(enc), secret);
});

test('ciphertext is non-deterministic (random IV) but decrypts the same', () => {
  const a = encrypt('same');
  const b = encrypt('same');
  assert.notEqual(a, b);
  assert.equal(decrypt(a), 'same');
  assert.equal(decrypt(b), 'same');
});

test('tampered ciphertext fails authentication', () => {
  const enc = encrypt('secret');
  const buf = Buffer.from(enc, 'base64');
  buf[buf.length - 1] ^= 0xff; // flip a byte in the ciphertext
  assert.throws(() => decrypt(buf.toString('base64')));
});
