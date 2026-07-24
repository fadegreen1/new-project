'use strict';

const mongoose = require('mongoose');

/**
 * Connect to MongoDB. Connection is OPTIONAL: the position sizer and the
 * liquidation/safety math never depend on the database. Mongo backs only the
 * trade journal and the tier-table cache, both of which degrade gracefully.
 *
 * We do not throw on failure — we log and let the app run in a degraded mode.
 */
let state = { connected: false, error: null, uri: null };

async function connectDb(uri = process.env.MONGODB_URI) {
  if (!uri) {
    state = { connected: false, error: 'MONGODB_URI not set', uri: null };
    console.warn('[db] MONGODB_URI not set — journal and Mongo tier cache disabled');
    return state;
  }
  state.uri = uri;
  mongoose.connection.on('connected', () => {
    state.connected = true;
    state.error = null;
  });
  mongoose.connection.on('disconnected', () => {
    state.connected = false;
  });
  mongoose.connection.on('error', (err) => {
    state.error = err.message;
  });

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 4000 });
    state.connected = true;
    state.error = null;
    console.log('[db] connected');
  } catch (err) {
    state.connected = false;
    state.error = err.message;
    console.warn(`[db] connection failed (running degraded): ${err.message}`);
  }
  return state;
}

function dbState() {
  // Never expose credentials. Redact user:pass from the URI before returning it
  // (this object is served publicly via /api/health).
  return {
    connected: state.connected,
    error: redactError(state.error),
    host: redactUri(state.uri),
    readyState: mongoose.connection.readyState,
  };
}

// Turn "mongodb+srv://user:pass@host/db?..." into "mongodb+srv://***@host/db".
function redactUri(uri) {
  if (!uri || typeof uri !== 'string') return null;
  try {
    return uri
      .replace(/\/\/[^@/]*@/, '//***@') // strip credentials
      .replace(/[?].*$/, ''); // strip query string (may contain secrets)
  } catch {
    return null;
  }
}

// Connection errors can echo the SRV host but not credentials; still, strip any
// accidental credential-looking substring defensively.
function redactError(err) {
  if (!err) return null;
  return String(err).replace(/\/\/[^@/\s]*@/, '//***@');
}

function isDbReady() {
  return mongoose.connection.readyState === 1;
}

module.exports = { connectDb, dbState, isDbReady, mongoose };
