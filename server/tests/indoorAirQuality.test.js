const test = require('node:test');
const assert = require('node:assert/strict');

const { deriveUsAqiFromPm25 } = require('../utils/indoorAirQuality');

test('PM2.5 uses the 2024 EPA hazardous range and caps AQI at 500', () => {
  assert.equal(deriveUsAqiFromPm25(225.4), 300);
  assert.equal(deriveUsAqiFromPm25(225.5), 301);
  assert.equal(deriveUsAqiFromPm25(325.4), 500);
  assert.equal(deriveUsAqiFromPm25(275.4), 400);
  assert.equal(deriveUsAqiFromPm25(325.5), 500);
});
