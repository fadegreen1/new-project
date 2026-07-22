'use strict';

const { mongoose } = require('../config/db');

/**
 * Cached MEXC maintenance-margin ladder for one symbol. This lets the tool
 * fall back to the last real MEXC data (clearly labelled with its age) when
 * the live endpoint is unreachable. Stale-but-real beats typed-from-memory.
 */
const tierSchema = new mongoose.Schema(
  {
    level: { type: Number, required: true },
    // maxVol may be Infinity in memory; Mongo cannot store Infinity, so a
    // single open-ended tier is persisted as null and read back as Infinity.
    maxVol: { type: Number, default: null },
    mmr: { type: Number, required: true },
  },
  { _id: false }
);

const tierTableSchema = new mongoose.Schema({
  symbol: { type: String, required: true, unique: true, uppercase: true, index: true },
  contractSize: { type: Number, required: true },
  tiered: { type: Boolean, default: true },
  tiers: { type: [tierSchema], required: true },
  source: { type: String, default: 'mexc:contract/detail' },
  fetchedAt: { type: Date, required: true },
});

module.exports = mongoose.models.TierTable || mongoose.model('TierTable', tierTableSchema);
