import test from 'node:test';
import assert from 'node:assert/strict';
import { formExperience } from '../src/lib/form-experience.ts';

test('an unchanged XP field is omitted so a stale form does not overwrite a reward', () => {
  assert.equal(formExperience('1500', 1500), undefined);
  assert.equal(formExperience('1500', 1800), 1500);
  assert.equal(formExperience(' 1500 ', 1500), undefined);
  assert.equal(formExperience('0', null), 0);
  assert.ok(Number.isNaN(formExperience('', 1500)));
});
