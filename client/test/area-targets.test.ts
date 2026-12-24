import test from 'node:test';
import assert from 'node:assert/strict';
import type { AreaView, TokenView } from '@quest-fast/shared';
import { editedSelection } from '../src/lib/area-target-context.ts';
import { applyAreaTemplate, areaTemplateChoices, attackerKey, type AreaTargetScene } from '../src/lib/area-targets.ts';

const grid = { enabled: true, cellSize: 10, offsetX: 0, offsetY: 0, snap: true, opacity: 0.6 };

function token(id: string, fields: Partial<TokenView> & Pick<TokenView, 'kind' | 'x' | 'y'>): TokenView {
  return {
    id, name: id, size: 'medium', avatarUrl: null, vitality: 'up', initials: 'T', characterId: null,
    combatantId: fields.kind === 'combatant' ? `cb-${id}` : null, encounterId: null, statblockId: null, ownerId: null,
    hidden: false, combatantHidden: false, movingBy: null, reach: null, ...fields,
  };
}

function area(id: string, fields: Partial<AreaView> & Pick<AreaView, 'name' | 'shape' | 'size' | 'x' | 'y'>): AreaView {
  return {
    id, width: 1.5, angle: 0, tint: 'crimson', hidden: false, anchorTokenId: null,
    createdBy: { userId: 'lia', name: 'Lia' }, ...fields,
  };
}

const scene = (overrides: Partial<AreaTargetScene> = {}): AreaTargetScene => ({
  id: 's1',
  grid,
  mapWidth: 100,
  mapHeight: 100,
  tokens: [
    token('kaelen', { kind: 'character', characterId: 'ch-kaelen', x: 55, y: 55 }),
    token('goblin', { kind: 'combatant', combatantId: 'c-goblin', x: 65, y: 55 }),
    token('bandit', { kind: 'combatant', combatantId: 'c-bandit', x: 65, y: 65, hidden: true }),
  ],
  areas: [
    area('teia', { name: 'Teia', shape: 'cube', size: 6, x: 50, y: 50 }),
    area('guardiao', { name: 'Espírito Guardião', shape: 'sphere', size: 4.5, x: 0, y: 0, anchorTokenId: 'kaelen' }),
    area('missing', { name: 'Sem âncora', shape: 'sphere', size: 3, x: 50, y: 50, anchorTokenId: 'gone' }),
  ],
  ...overrides,
});

const reference = {
  sceneId: 's1',
  geometry: { shape: 'cube' as const, size: 3, width: 1.5, x: 50, y: 50, angle: 0 },
  mapWidth: 100,
  mapHeight: 100,
};

test('the picker offers the recent reference and the scene areas, skipping an area whose anchor is absent', () => {
  const choices = areaTemplateChoices(scene(), reference);
  assert.deepEqual(choices.map(({ id, label }) => [id, label]), [
    ['reference', 'Cubo de 3 m — referência recente'],
    ['area:teia', 'Teia — Cubo de 6 m'],
    ['area:guardiao', 'Espírito Guardião — Esfera de 4,5 m'],
  ]);
  assert.deepEqual(areaTemplateChoices(scene({ id: 'other' }), reference).map(({ id }) => id), ['area:teia', 'area:guardiao']);
});

test('applying the area uses the projected scene and encounter, excluding the attacker and the unseen', () => {
  const current = scene();
  const choice = areaTemplateChoices(current, reference)[0]!;
  const targets = [
    { id: 'c-kaelen', characterId: 'ch-kaelen', name: 'Kaelen', healthBand: 'unhurt' as const, hpCurrent: 10, hpMax: 10, defeated: false },
    { id: 'c-goblin', characterId: null, name: 'Goblin', healthBand: 'unhurt' as const, hpCurrent: 7, hpMax: 7, defeated: false },
    { id: 'c-bandit', characterId: null, name: 'Bandido', healthBand: 'unhurt' as const, hpCurrent: 11, hpMax: 11, defeated: false },
  ];
  const owner = { characterId: 'ch-kaelen', combatantId: 'c-kaelen' };
  assert.equal(attackerKey(owner), 'ch-kaelen|c-kaelen');
  // The player's scene has no hidden token: the bandit is not counted.
  const playerScene = { ...current, tokens: current.tokens.filter((candidate) => !candidate.hidden) };
  assert.deepEqual(applyAreaTemplate(choice, playerScene, targets, owner), { targetIds: ['c-goblin'], total: 1 });
  // The master receives the hidden token and sees the bandit on the map.
  assert.deepEqual(applyAreaTemplate(choice, current, targets, owner), { targetIds: ['c-goblin', 'c-bandit'], total: 2 });
});

test('applying a following area counts its reach from the anchor token', () => {
  const current = scene();
  const guardian = areaTemplateChoices(current, null).find(({ id }) => id === 'area:guardiao')!;
  const owner = { characterId: null, combatantId: 'c-other' };
  const targets = [
    { id: 'c-kaelen', characterId: 'ch-kaelen', name: 'Kaelen', healthBand: 'unhurt' as const, hpCurrent: 10, hpMax: 10, defeated: false },
  ];
  assert.deepEqual(applyAreaTemplate(guardian, current, targets, owner), { targetIds: ['c-kaelen'], total: 1 });
});

test('without a grid applying an area returns no targets', () => {
  const current = scene({ grid: { ...grid, enabled: false } });
  const choice = areaTemplateChoices(current, reference)[0]!;
  const targets = [
    { id: 'c-goblin', characterId: null, name: 'Goblin', healthBand: 'unhurt' as const, hpCurrent: 7, hpMax: 7, defeated: false },
  ];
  assert.deepEqual(applyAreaTemplate(choice, current, targets, { characterId: null, combatantId: 'c-kaelen' }), { targetIds: [], total: 0 });
});

test('the recent reference follows a replaced map in proportion, as the tokens do', () => {
  const owner = { characterId: null, combatantId: 'c-other' };
  const targets = [
    { id: 'c-goblin', characterId: null, name: 'Goblin', healthBand: 'unhurt' as const, hpCurrent: 7, hpMax: 7, defeated: false },
  ];
  const before = scene();
  const after = scene({
    mapWidth: 200,
    mapHeight: 300,
    grid: { ...grid, cellSize: 20 },
    tokens: before.tokens.map((candidate) => ({ ...candidate, x: candidate.x * 2, y: candidate.y * 3 })),
  });
  const choice = areaTemplateChoices(after, reference)[0]!;
  assert.deepEqual([choice.geometry.x, choice.geometry.y, choice.geometry.size], [100, 150, 3]);
  assert.deepEqual(applyAreaTemplate(areaTemplateChoices(before, reference)[0]!, before, targets, owner).targetIds, ['c-goblin']);
  assert.deepEqual(applyAreaTemplate(choice, after, targets, owner).targetIds, ['c-goblin']);
});

test('a manual edit clears the notice and keeps who the area hit, even with no one ticked', () => {
  const hitIds = ['c-1', 'c-2', 'c-3'];
  const applied = { templateName: 'Teia', total: 3, selected: 2 };
  const emptied = editedSelection({ targetIds: ['c-1', 'c-2'], applied, hitIds }, []);
  assert.deepEqual(emptied, { targetIds: [], applied: null, hitIds });
  assert.deepEqual(editedSelection(emptied, ['c-3']), { targetIds: ['c-3'], applied: null, hitIds });
  assert.deepEqual(editedSelection(undefined, ['c-3']), { targetIds: ['c-3'], applied: null, hitIds: undefined });
});
