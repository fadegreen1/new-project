'use strict';

/**
 * Trading session from the UTC hour, with a typical-volatility hint. Windows are
 * simplified to the dominant session (real sessions overlap). Pure.
 *
 * @returns {{name:string, typicalVolatility:'high'|'moderate'|'low', utcHour:number}}
 */
function currentSession(date = new Date()) {
  const h = date.getUTCHours();
  if (h >= 12 && h < 16) return { name: 'London/New York overlap', typicalVolatility: 'high', utcHour: h };
  if (h >= 16 && h < 21) return { name: 'New York', typicalVolatility: 'high', utcHour: h };
  if (h >= 7 && h < 12) return { name: 'London', typicalVolatility: 'high', utcHour: h };
  if (h >= 0 && h < 7) return { name: 'Asian (Tokyo)', typicalVolatility: 'moderate', utcHour: h };
  return { name: 'Sydney / off-hours', typicalVolatility: 'low', utcHour: h }; // 21:00–24:00 UTC
}

module.exports = { currentSession };
