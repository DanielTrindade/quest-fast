import test from 'node:test';
import assert from 'node:assert/strict';
import type { RewardDistributedPayload } from '@quest-fast/shared';
import { coinsText, rewardEventLines } from '../src/lib/reward-feed.ts';

const emptyCoins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };

test('coins list only the denominations that exist', () => {
  assert.equal(coinsText({ gp: 101, sp: 2 }), '2 PP, 101 PO');
  assert.equal(coinsText({}), '');
});

test('a reward event reads XP, milestone, split with remainder and items', () => {
  const xp: RewardDistributedPayload = {
    kind: 'reward.distributed',
    characters: [{ id: 'c1', name: 'Kaelen' }, { id: 'c2', name: 'Mira' }],
    reward: { kind: 'xp', xp: 300 },
    coins: { total: { ...emptyCoins, gp: 101 }, share: { ...emptyCoins, gp: 50 }, remainder: { ...emptyCoins, gp: 1 } },
    items: [{ name: 'Poção de cura', quantity: 2, note: 'Vermelha', characterId: 'c1', characterName: 'Kaelen' }],
  };
  assert.deepEqual(rewardEventLines(xp, 'Lia Martins'), [
    'Lia Martins distribuiu 300 XP para Kaelen e Mira.',
    'Moedas: 101 PO no total; 50 PO para cada personagem; sobra de 1 PO para o baú do grupo.',
    'Item: Poção de cura ×2 para Kaelen (Vermelha).',
  ]);

  assert.deepEqual(rewardEventLines({ ...xp, coins: null, items: [], xpCapped: [{ id: 'c2', name: 'Mira' }] }, 'Lia Martins'), [
    'Lia Martins distribuiu 300 XP para Kaelen e Mira.',
    'No teto de 355.000 XP: Mira.',
  ]);

  const milestone: RewardDistributedPayload = {
    kind: 'reward.distributed',
    characters: [{ id: 'c1', name: 'Kaelen' }],
    reward: { kind: 'milestone', milestone: 'Derrotaram o dragão' },
    coins: { total: { ...emptyCoins, cp: 2 }, share: emptyCoins, remainder: { ...emptyCoins, cp: 2 } },
    items: [],
  };
  assert.deepEqual(rewardEventLines(milestone, 'Lia Martins'), [
    'Lia Martins registrou o marco “Derrotaram o dragão” para Kaelen.',
    'Moedas: 2 PC no total; nada dividido entre os personagens; sobra de 2 PC para o baú do grupo.',
  ]);

  const exact: RewardDistributedPayload = {
    kind: 'reward.distributed',
    characters: [{ id: 'c1', name: 'Kaelen' }],
    reward: null,
    coins: { total: { ...emptyCoins, ep: 4 }, share: { ...emptyCoins, ep: 4 }, remainder: emptyCoins },
    items: [],
  };
  assert.deepEqual(rewardEventLines(exact, 'Lia Martins'), [
    'Moedas: 4 PE no total; 4 PE para cada personagem; sem sobra.',
  ]);
});
