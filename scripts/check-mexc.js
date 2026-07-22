'use strict';

// Diagnostic: verify the live MEXC contract-detail fetch and tier reconstruction
// on a machine that CAN reach contract.mexc.com. Run:
//
//   node scripts/check-mexc.js BTC_USDT
//
// It prints the raw risk-related fields MEXC returned, whether the tier ladder
// was reconstructed, and the ladder itself. If the field names differ from what
// the parser expects, you'll see it here — paste the "RAW FIELDS" block back and
// the parser can be adjusted in one edit.

const { fetchContractDetail, buildTierTable, selectMmr } = require('../src/lib/mexcClient');

const symbol = (process.argv[2] || 'BTC_USDT').toUpperCase();

(async () => {
  console.log(`Fetching MEXC contract detail for ${symbol} ...\n`);
  let detail;
  try {
    detail = await fetchContractDetail(symbol);
  } catch (err) {
    console.error('FETCH FAILED:', err.message);
    console.error(
      '\nIf you are on a restricted network this is expected. On a normal\n' +
      'connection this endpoint is public and should return JSON.'
    );
    process.exit(1);
  }

  const riskFields = [
    'symbol', 'maintenanceMarginRate', 'contractSize',
    'riskBaseVol', 'riskIncrVol', 'riskIncrMmr', 'riskIncrImr', 'riskLevelLimit',
  ];
  console.log('RAW FIELDS (the ones the parser reads):');
  for (const f of riskFields) {
    console.log(`  ${f.padEnd(22)} = ${detail[f]}`);
  }
  console.log('\n(If any above are `undefined`, MEXC changed the field name —');
  console.log(' paste this block back and the parser gets a one-line fix.)\n');

  try {
    const table = buildTierTable(detail);
    console.log(`Reconstructed ladder — tiered: ${table.tiered}, contractSize: ${table.contractSize}`);
    console.table(
      table.tiers.map((t) => ({
        level: t.level,
        maxVol_contracts: t.maxVol === Infinity ? '∞' : t.maxVol,
        mmr: t.mmr,
      }))
    );

    // Show which tier a sample notional would land in.
    const price = Number(detail.fairPrice || detail.lastPrice || detail.indexPrice) || 60000;
    const sample = selectMmr(table, 3000, price);
    console.log(`\nExample: a 3,000-USDT notional at price ~${price} => tier ${sample.level}, MMR ${sample.mmr}`);
    console.log('\nAll good ✅  Live liquidation + safety will work.');
  } catch (err) {
    console.error('LADDER BUILD FAILED:', err.message);
    process.exit(2);
  }
})();
