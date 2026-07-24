'use strict';

const { mongoose } = require('../config/db');

/**
 * De-duplication state for scheduled alerts. Persisted so a cold start (the
 * free-tier app sleeping and waking) does not re-fire the same signal. One row
 * per symbol+interval+signalKey records when it last fired.
 */
const alertStateSchema = new mongoose.Schema({
  symbol: { type: String, required: true, uppercase: true },
  interval: { type: String, required: true },
  signalKey: { type: String, required: true },
  firedAt: { type: Date, required: true },
});
alertStateSchema.index({ symbol: 1, interval: 1, signalKey: 1 }, { unique: true });

module.exports = mongoose.models.AlertState || mongoose.model('AlertState', alertStateSchema);
