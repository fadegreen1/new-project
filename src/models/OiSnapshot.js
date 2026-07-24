'use strict';

const { mongoose } = require('../config/db');

/**
 * Latest open-interest snapshot per symbol, so successive scans can report
 * whether OI is rising or falling (real money entering/leaving positions).
 */
const oiSnapshotSchema = new mongoose.Schema({
  symbol: { type: String, required: true, unique: true, uppercase: true, index: true },
  oi: { type: Number, required: true },
  at: { type: Date, required: true },
});

module.exports = mongoose.models.OiSnapshot || mongoose.model('OiSnapshot', oiSnapshotSchema);
