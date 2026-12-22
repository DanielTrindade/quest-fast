import test from 'node:test';
import assert from 'node:assert/strict';
import { fromDateTimeLocalValue, toDateTimeLocalValue, viewerTimeZone } from '../src/lib/session-time.ts';

test('a datetime-local value and a UTC instant convert both ways in the local time zone', () => {
  const iso = new Date(2026, 11, 13, 19, 30).toISOString();
  assert.equal(toDateTimeLocalValue(iso), '2026-12-13T19:30');
  assert.equal(fromDateTimeLocalValue('2026-12-13T19:30'), iso);
});

test('invalid values do not become dates', () => {
  assert.equal(toDateTimeLocalValue('não é data'), '');
  assert.equal(fromDateTimeLocalValue(''), null);
  assert.equal(fromDateTimeLocalValue('13/12/2026 19:30'), null);
  assert.equal(fromDateTimeLocalValue('2026-02-30T19:30'), null);
});

test('the viewer time zone is an IANA name', () => {
  const zone = viewerTimeZone();
  assert.ok(zone.length > 0);
  assert.doesNotThrow(() => new Intl.DateTimeFormat('pt-BR', { timeZone: zone }));
});
