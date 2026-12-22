import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTER_LIMITS, type Coins } from './sheet.ts';
import {
  REWARD_LIMITS,
  XP_THRESHOLDS,
  advancementStatus,
  applyXpGain,
  consumePendingMilestones,
  nextLevelXp,
  parseRewardDistribution,
  splitCoins,
  xpForLevel,
} from './rewards.ts';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';

const empty = (): Coins => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });

test('5e experience thresholds cover levels 1 to 20 and stop at 355.000', () => {
  assert.equal(XP_THRESHOLDS.length, 20);
  assert.equal(xpForLevel(1), 0);
  assert.equal(xpForLevel(2), 300);
  assert.equal(xpForLevel(4), 2700);
  assert.equal(xpForLevel(5), 6500);
  assert.equal(xpForLevel(20), 355000);
  assert.equal(xpForLevel(0), null);
  assert.equal(xpForLevel(21), null);
  assert.deepEqual(nextLevelXp(1), { level: 2, xp: 300 });
  assert.deepEqual(nextLevelXp(19), { level: 20, xp: 355000 });
  assert.equal(nextLevelXp(20), null);
});

test('advancement only signals the next level threshold or a pending milestone; it never changes the level', () => {
  assert.deepEqual(advancementStatus(4, 1500, 0), {
    nextLevel: { level: 5, xp: 6500, reached: false },
    pendingMilestones: 0,
    needsLevelUp: false,
  });
  assert.deepEqual(advancementStatus(4, 6500, 0), {
    nextLevel: { level: 5, xp: 6500, reached: true },
    pendingMilestones: 0,
    needsLevelUp: true,
  });
  assert.equal(advancementStatus(4, 1500, 1).needsLevelUp, true);
  assert.equal(advancementStatus(20, 355000, 0).nextLevel, null);
  assert.equal(advancementStatus(20, 355000, 2).needsLevelUp, true);
});

test('XP gains add to the sheet, stopping at 355.000 and refusing non-positive values', () => {
  assert.deepEqual(applyXpGain(1500, 300), { experience: 1800, capped: false });
  assert.deepEqual(applyXpGain(0, REWARD_LIMITS.xp.max), { experience: 355000, capped: false });
  assert.deepEqual(applyXpGain(300000, 55000), { experience: 355000, capped: false });
  assert.deepEqual(applyXpGain(300000, 55001), { experience: 355000, capped: true });
  assert.deepEqual(applyXpGain(355000, 300), { experience: 355000, capped: true });
  assert.deepEqual(applyXpGain(0, 0), { error: 'invalid' });
  assert.deepEqual(applyXpGain(0, -10), { error: 'invalid' });
  assert.deepEqual(applyXpGain(0, 1.5), { error: 'invalid' });
  assert.equal(CHARACTER_LIMITS.experience.max, 355000);
});

test('coins split equally by denomination with the remainder kept explicit, with no exchange', () => {
  const split = splitCoins({ gp: 101, sp: 2, cp: 5 }, 3);
  assert.ok('share' in split);
  assert.deepEqual(split.total, { ...empty(), cp: 5, sp: 2, gp: 101 });
  assert.deepEqual(split.share, { ...empty(), cp: 1, sp: 0, gp: 33 });
  assert.deepEqual(split.remainder, { ...empty(), cp: 2, sp: 2, gp: 2 });

  const many = splitCoins({ pp: 7 }, 4);
  assert.ok('share' in many);
  assert.deepEqual(many.total, { ...empty(), pp: 7 });
  assert.deepEqual(many.share, { ...empty(), pp: 1 });
  assert.deepEqual(many.remainder, { ...empty(), pp: 3 });

  const exact = splitCoins({ ep: 12 }, 3);
  assert.ok('share' in exact);
  assert.deepEqual(exact.total, { ...empty(), ep: 12 });
  assert.deepEqual(exact.share, { ...empty(), ep: 4 });
  assert.deepEqual(exact.remainder, empty());

  assert.ok('error' in splitCoins({ gp: 1 }, 0));
  assert.ok('error' in splitCoins({ gp: -1 }, 2));
});

test('pending milestones are consumed by levels gained, and never increase', () => {
  assert.equal(consumePendingMilestones(2, 3, 4), 1);
  assert.equal(consumePendingMilestones(2, 3, 5), 0);
  assert.equal(consumePendingMilestones(1, 3, 4), 0);
  assert.equal(consumePendingMilestones(1, 3, 3), 1);
  assert.equal(consumePendingMilestones(1, 3, 2), 1);
  assert.equal(consumePendingMilestones(0, 3, 4), 0);
});

test('a distribution request names recipients and at least one reward, with trimmed fields', () => {
  const parsed = parseRewardDistribution({
    requestId: REQUEST_ID,
    characterIds: ['c1', 'c2'],
    reward: { kind: 'xp', xp: 300 },
    coins: { gp: 10 },
    items: [{ name: '  Poção de cura ', quantity: 2, recipient: 'ignored', note: '  Vermelha ', characterId: 'c1' }],
  });
  assert.ok('distribution' in parsed);
  assert.deepEqual(parsed.distribution, {
    requestId: REQUEST_ID,
    characterIds: ['c1', 'c2'],
    reward: { kind: 'xp', xp: 300 },
    coins: { gp: 10 },
    items: [{ name: 'Poção de cura', quantity: 2, note: 'Vermelha', characterId: 'c1' }],
  });

  const milestone = parseRewardDistribution({
    requestId: REQUEST_ID,
    characterIds: ['c1'],
    reward: { kind: 'milestone', milestone: '  Derrotaram o dragão  ' },
  });
  assert.ok('distribution' in milestone);
  assert.deepEqual(milestone.distribution.reward, { kind: 'milestone', milestone: 'Derrotaram o dragão' });
});

test('a distribution request refuses malformed ids, empty recipients and unsafe values', () => {
  const base = { requestId: REQUEST_ID, characterIds: ['c1'], reward: { kind: 'xp', xp: 300 } };
  for (const raw of [
    null,
    { ...base, requestId: 'not-a-uuid' },
    { ...base, characterIds: [] },
    { ...base, characterIds: ['c1', 'c1'] },
    { ...base, characterIds: [''] },
    { requestId: REQUEST_ID, characterIds: ['c1'] },
    { ...base, reward: { kind: 'xp', xp: 0 } },
    { ...base, reward: { kind: 'xp', xp: REWARD_LIMITS.xp.max + 1 } },
    { ...base, reward: { kind: 'milestone', milestone: '   ' } },
    { ...base, reward: { kind: 'milestone', milestone: 'a'.repeat(REWARD_LIMITS.milestone + 1) } },
    { ...base, reward: { kind: 'gold', amount: 1 } },
    { ...base, coins: { gp: 0 } },
    { ...base, coins: { gp: -1 } },
    { ...base, items: [{ name: 'Corda', quantity: 1, characterId: 'c2' }] },
    { ...base, items: [{ name: '', quantity: 1, characterId: 'c1' }] },
    { ...base, items: 'not-a-list' },
  ]) {
    assert.ok('error' in parseRewardDistribution(raw), JSON.stringify(raw));
  }
});
