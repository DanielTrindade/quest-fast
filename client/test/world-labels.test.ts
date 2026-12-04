import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSessionDate, searchKey, titleMatches } from '../src/lib/world-labels.ts';

test('a session date reads as day, month and year, without a time zone shift', () => {
  assert.equal(formatSessionDate('2026-11-13'), '13/11/2026');
  assert.equal(formatSessionDate('2026-01-01'), '01/01/2026');
  assert.equal(formatSessionDate('ontem'), '—');
});

test('search ignores accents and case', () => {
  assert.equal(searchKey('Taverna do Javali Ébrio'), 'taverna do javali ebrio');
  assert.ok(titleMatches('Missão: Ruínas', searchKey('ruinas')));
  assert.ok(titleMatches('Qualquer', ''));
  assert.ok(!titleMatches('Phandalin', searchKey('beholder')));
});
