import test from 'node:test';
import assert from 'node:assert/strict';
import { REWARD_REQUEST_CONFLICT } from '@quest-fast/shared';
import { ApiError } from '../src/lib/api.ts';
import {
  REWARD_CONFLICT_NOTICE,
  buildRewardDraft,
  emptyCoinDraft,
  isRewardRequestConflict,
  newDraftItem,
  newRewardRequestId,
  parseCoinsDraft,
  toggleRewardRecipient,
} from '../src/lib/reward-form.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('a request id is a fresh UUID', () => {
  assert.match(newRewardRequestId(), UUID);
  assert.notEqual(newRewardRequestId(), newRewardRequestId());
});

test('only the reused-request conflict gets the check-the-feed notice', () => {
  const conflict = new ApiError(409, REWARD_REQUEST_CONFLICT);
  assert.equal(isRewardRequestConflict(conflict), true);
  assert.match(REWARD_CONFLICT_NOTICE, /pode ter sido aplicada/);
  assert.match(REWARD_CONFLICT_NOTICE, /confira o feed/);
  assert.equal(isRewardRequestConflict(new ApiError(409, 'Esta mesa está arquivada.')), false);
  assert.equal(isRewardRequestConflict(new ApiError(422, REWARD_REQUEST_CONFLICT)), false);
  assert.equal(isRewardRequestConflict(new Error(REWARD_REQUEST_CONFLICT)), false);
});

test('coin draft reads non-negative integers and omits zero denominations', () => {
  const draft = emptyCoinDraft();
  draft.gp = '101';
  draft.sp = '0';
  assert.deepEqual(parseCoinsDraft(draft), { coins: { gp: 101 } });
  assert.deepEqual(parseCoinsDraft(emptyCoinDraft()), { coins: null });
  const invalid = emptyCoinDraft();
  invalid.gp = '-1';
  assert.ok('error' in parseCoinsDraft(invalid));
  invalid.gp = '1,5';
  assert.ok('error' in parseCoinsDraft(invalid));
});

test('deselecting a character moves its items to the first remaining recipient', () => {
  const item = { ...newDraftItem('mira'), name: 'Poção' };
  const next = toggleRewardRecipient(['kaelen', 'mira'], [item], 'kaelen', false);
  assert.deepEqual(next.selectedIds, ['mira']);
  assert.equal(next.items[0]!.characterId, 'mira');
  const removed = toggleRewardRecipient(['mira'], [item], 'mira', false);
  assert.deepEqual(removed.selectedIds, []);
  assert.equal(removed.items[0]!.characterId, '');
  const added = toggleRewardRecipient([], [{ ...newDraftItem(''), name: 'Corda' }], 'kaelen', true);
  assert.equal(added.items[0]!.characterId, 'kaelen');
});

test('the draft validates with the server parser before showing the preview', () => {
  const xp = buildRewardDraft({
    requestId: newRewardRequestId(),
    characterIds: ['kaelen'],
    mode: 'xp',
    xp: '300',
    milestone: '',
    coinDraft: emptyCoinDraft(),
    items: [],
  });
  assert.ok('distribution' in xp);
  assert.deepEqual(xp.distribution.reward, { kind: 'xp', xp: 300 });

  const empty = buildRewardDraft({
    requestId: newRewardRequestId(),
    characterIds: [],
    mode: 'treasure',
    xp: '',
    milestone: '',
    coinDraft: emptyCoinDraft(),
    items: [],
  });
  assert.ok('error' in empty);

  const item = buildRewardDraft({
    requestId: newRewardRequestId(),
    characterIds: ['kaelen'],
    mode: 'milestone',
    xp: '',
    milestone: 'Derrotaram o dragão',
    coinDraft: { ...emptyCoinDraft(), gp: '2' },
    items: [{ ...newDraftItem('kaelen'), name: 'Poção', quantity: '2', note: 'Vermelha' }],
  });
  assert.ok('distribution' in item);
  assert.deepEqual(item.distribution.reward, { kind: 'milestone', milestone: 'Derrotaram o dragão' });
  assert.deepEqual(item.distribution.coins, { gp: 2 });
  assert.deepEqual(item.distribution.items?.[0], { name: 'Poção', quantity: 2, note: 'Vermelha', characterId: 'kaelen' });
});
