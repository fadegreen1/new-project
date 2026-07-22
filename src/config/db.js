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
  return { ...state, readyState: mongoose.connection.readyState };
}

function isDbReady() {
  return mongoose.connection.readyState === 1;
}

module.exports = { connectDb, dbState, isDbReady, mongoose };
