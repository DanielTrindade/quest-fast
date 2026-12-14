import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDateTimeInTimeZone,
  formatTimeInTimeZone,
  isValidTimeZone,
  localDateInTimeZone,
  parseIsoInstant,
  parseNextSessionAt,
} from './session.ts';

test('the next session is stored as a UTC instant or cleared with null', () => {
  assert.deepEqual(parseNextSessionAt(null), { value: null });
  assert.deepEqual(parseNextSessionAt('2026-12-13T22:00:00.000Z'), { value: '2026-12-13T22:00:00.000Z' });
  assert.deepEqual(parseNextSessionAt('2026-12-13T19:00:00-03:00'), { value: '2026-12-13T22:00:00.000Z' });
  assert.deepEqual(parseNextSessionAt('2026-12-13T22:00:00.900Z'), { value: '2026-12-13T22:00:00.000Z' });
});

test('invalid next session values are refused', () => {
  for (const value of [undefined, '', '2026-02-30T19:00:00Z', '2026-12-13T24:00:00Z', '2026-12-13T19:00', '2026-12-13', 12, 'amanhã']) {
    const parsed = parseNextSessionAt(value);
    assert.ok('error' in parsed, String(value));
  }
  assert.equal(parseIsoInstant('2026-12-13T19:00:00+15:00'), null);
  assert.equal(parseIsoInstant('2026-02-29T19:00:00Z'), null);
  assert.ok(parseIsoInstant('2028-02-29T19:00:00Z'));
});

test('a time zone decides the local day and time of an instant', () => {
  const lateUtc = '2026-12-14T01:30:00.000Z';
  assert.equal(localDateInTimeZone(lateUtc, 'America/Sao_Paulo'), '2026-12-13');
  assert.equal(localDateInTimeZone(lateUtc, 'Asia/Tokyo'), '2026-12-14');
  assert.equal(formatTimeInTimeZone(lateUtc, 'America/Sao_Paulo'), '22:30');
  assert.equal(formatDateTimeInTimeZone(lateUtc, 'Asia/Tokyo'), '14/12/2026 10:30');
});

test('the formatted time follows the daylight saving change of the zone', () => {
  assert.equal(formatDateTimeInTimeZone('2026-03-08T06:30:00.000Z', 'America/New_York'), '08/03/2026 01:30');
  assert.equal(formatDateTimeInTimeZone('2026-03-08T07:30:00.000Z', 'America/New_York'), '08/03/2026 03:30');
});

test('only real IANA time zones are accepted', () => {
  for (const zone of ['UTC', 'America/Sao_Paulo', 'Europe/Lisbon', 'Asia/Tokyo']) assert.ok(isValidTimeZone(zone), zone);
  for (const zone of ['', 'Mars/Base', 'Sao Paulo', 42, null, 'x'.repeat(65)]) assert.ok(!isValidTimeZone(zone), String(zone));
});
