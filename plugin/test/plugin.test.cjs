const test = require('node:test');
const assert = require('node:assert');
const { propertiesOf, upcomingHours, forecastUrl } = require('../src/plugin/index.js');

// Shape of a real Open-Meteo response (timezone=GMT => hourly times UTC),
// trimmed. Values from Gothenburg 2026-12-28.
const sample = {
  latitude: 57.70521, longitude: 11.973724, utc_offset_seconds: 0,
  timezone: 'GMT',
  hourly_units: { time: 'iso8601', precipitation_probability: '%' },
  hourly: {
    time: ['2026-12-28T10:00', '2026-12-28T11:00', '2026-12-28T12:00',
           '2026-12-28T13:00', '2026-12-28T14:00', '2026-12-28T15:00',
           '2026-12-28T16:00', '2026-12-28T17:00', '2026-12-28T18:00',
           '2026-12-28T19:00', '2026-12-28T20:00'],
    precipitation_probability: [4, 0, 0, 10, 40, 70, 20, 5, 15, 25, 35],
  },
};
// 10:40 UTC = 11:40 in Gothenburg; next full hour is 11:00 UTC.
const now = Date.parse('2026-12-28T10:40:00Z');

test('upcomingHours starts at next full hour, skipping current/past', () => {
  const hours = upcomingHours(sample, now);
  assert.equal(hours.length, 10);
  assert.equal(hours[0].pct, 0);
  assert.equal(new Date(hours[0].atMs).getUTCHours(), 11);
});

test('propertiesOf exposes next 3h, next hour, max 6h, summary', () => {
  const p = propertiesOf(sample, now, 'phone location');
  assert.equal(p.next_3h.shortText.text, '0% 0% 10%');
  assert.equal(p.next_hour.shortText.text, '0%');
  assert.deepEqual(p.next_hour.numericValue, { value: 0, unit: '%', min: 0, max: 100 });
  assert.equal(p.max_6h.shortText.text, '70%'); // hours 11..16 UTC
  assert.equal(p.summary.shortText.text, 'Rain 0% 0% 10%');
  assert.match(p.next_3h.longText.text, /^Rain \d\d:00 0% · \d\d:00 0% · \d\d:00 10%$/);
});

test('junk / empty forecast yields null, not a crash', () => {
  assert.equal(propertiesOf(null, now), null);
  assert.equal(propertiesOf({}, now), null);
  assert.equal(propertiesOf({ hourly: { time: [], precipitation_probability: [] } }, now), null);
  assert.equal(propertiesOf(sample, Date.parse('2027-01-01T00:00:00Z')), null);
});

test('null probabilities are skipped, values clamped', () => {
  const s = { hourly: { time: sample.hourly.time,
    precipitation_probability: [null, 140, -5, 10, 40, 70, 20, 5, 15, 25, 35] } };
  const p = propertiesOf(s, now);
  assert.equal(p.next_hour.shortText.text, '100%');
  assert.equal(p.next_3h.shortText.text, '100% 0% 10%');
});

test('forecastUrl asks Open-Meteo for hourly probability in GMT', () => {
  const url = forecastUrl(57.7089, 11.9746);
  assert.match(url, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/);
  assert.match(url, /hourly=precipitation_probability/);
  assert.match(url, /timezone=GMT/);
});

test('in_2_4_8h snaps +2/+4/+8h to nearest full hour', () => {
  // now 10:40 UTC: +2h=12:40 -> 13:00 (10%), +4h=14:40 -> 15:00 (70%),
  // +8h=18:40 -> 19:00 (25%).
  const p = propertiesOf(sample, now, 'phone location');
  assert.equal(p.in_2_4_8h.shortText.text, '10% 70% 25%');
  assert.equal(p.in_2h.shortText.text, '10%');
  assert.equal(p.in_4h.shortText.text, '70%');
  assert.equal(p.in_8h.shortText.text, '25%');
  assert.deepEqual(p.in_8h.numericValue, { value: 25, unit: '%', min: 0, max: 100 });
  assert.equal(p.summary_2_4_8h.shortText.text, 'Rain +2h 10% +4h 70% +8h 25%');
  assert.match(p.in_2_4_8h.longText.text,
    /^Rain \+2h \d\d:00 10% · \+4h \d\d:00 70% · \+8h \d\d:00 25%$/);
  // Existing metrics unchanged.
  assert.equal(p.next_3h.shortText.text, '0% 0% 10%');
  assert.equal(p.max_6h.shortText.text, '70%');
});

test('in_2_4_8h rounds down before :30, ties to the later hour', () => {
  // 10:10 UTC: +2h=12:10 -> 12:00 (0%), +4h=14:10 -> 14:00 (40%),
  // +8h=18:10 -> 18:00 (15%).
  const early = propertiesOf(sample, Date.parse('2026-12-28T10:10:00Z'));
  assert.equal(early.in_2_4_8h.shortText.text, '0% 40% 15%');
  // 10:30 UTC: +2h=12:30 is equidistant; later hour 13:00 (10%) wins.
  const tie = propertiesOf(sample, Date.parse('2026-12-28T10:30:00Z'));
  assert.equal(tie.in_2h.shortText.text, '10%');
});

test('missing +8h forecast shows --%, not a neighbouring hour', () => {
  const truncated = { hourly: {
    time: sample.hourly.time.slice(0, 8),
    precipitation_probability: sample.hourly.precipitation_probability.slice(0, 8),
  } };
  const p = propertiesOf(truncated, now);
  assert.equal(p.in_2_4_8h.shortText.text, '10% 70% --%');
  assert.equal(p.in_8h.shortText.text, '--%');
  assert.equal(p.in_8h.numericValue, undefined);
  assert.match(p.summary_2_4_8h.longText.text, /\+8h --%$/);
});
