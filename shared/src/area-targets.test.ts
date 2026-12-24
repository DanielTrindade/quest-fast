import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areaTargets,
  isTokenVisible,
  type AreaTargetCombatant,
  type AreaTargetToken,
  type GridSettings,
  type SceneFog,
  type Size,
  type TokenView,
} from './index.ts';

/** 1,5 m = 10 px, and cell (column, row) has its centre at (column + 0,5, row + 0,5) × 10. */
const grid: GridSettings = { enabled: true, cellSize: 10, offsetX: 0, offsetY: 0, snap: true, opacity: 0.6 };
const map = { width: 1000, height: 1000 };

const at = (column: number, row: number) => ({ x: column * 10 + 5, y: row * 10 + 5 });

function token(id: string, column: number, row: number, extra: Partial<AreaTargetToken> = {}): AreaTargetToken {
  return { id, characterId: null, combatantId: `cb-${id}`, size: 'medium', ...at(column, row), ...extra };
}

function combatant(id: string, extra: Partial<AreaTargetCombatant> = {}): AreaTargetCombatant {
  return { id, characterId: null, defeated: false, ...extra };
}

const cube = (size = 15, x = 0, y = 0) => ({ shape: 'cube' as const, size, width: 1.5, x, y, angle: 0 });

test('an area preselects the visible combatants it hits, in the order given', () => {
  const tokens = [
    token('a', 0, 0, { combatantId: 'goblin-2' }),
    token('b', 1, 0, { combatantId: 'goblin-1' }),
    token('c', 12, 0, { combatantId: 'outside' }),
  ];
  const combatants = [
    combatant('goblin-1'),
    combatant('goblin-2'),
    combatant('outside'),
    combatant('no-token'),
  ];
  assert.deepEqual(areaTargets({ area: cube(), tokens, combatants, grid, map }), {
    targetIds: ['goblin-1', 'goblin-2'],
    total: 2,
  });
});

test('a character token matches its combatant by characterId, without a combatantId', () => {
  const tokens = [
    token('kaelen', 0, 0, { characterId: 'ch-kaelen', combatantId: null }),
    token('goblin', 1, 0, { combatantId: 'cb-goblin' }),
  ];
  const combatants = [
    combatant('c-kaelen', { characterId: 'ch-kaelen' }),
    combatant('cb-goblin'),
  ];
  assert.deepEqual(areaTargets({ area: cube(), tokens, combatants, grid, map }).targetIds, ['c-kaelen', 'cb-goblin']);
});

test('allies enter, the attacker and defeated creatures leave, a character at 0 HP stays', () => {
  const tokens = [
    token('attacker', 0, 0, { characterId: 'ch-attacker', combatantId: null }),
    token('ally', 1, 0, { characterId: 'ch-ally', combatantId: null }),
    token('downed-ally', 2, 0, { characterId: 'ch-down', combatantId: null }),
    token('defeated', 3, 0, { combatantId: 'goblin-dead' }),
  ];
  const combatants = [
    combatant('c-attacker', { characterId: 'ch-attacker' }),
    combatant('c-ally', { characterId: 'ch-ally' }),
    combatant('c-down', { characterId: 'ch-down' }),
    combatant('goblin-dead', { defeated: true }),
  ];
  assert.deepEqual(areaTargets({
    area: cube(),
    tokens,
    combatants,
    grid,
    map,
    attacker: { characterId: 'ch-attacker', combatantId: 'c-attacker' },
  }), { targetIds: ['c-ally', 'c-down'], total: 2 });
});

test('duplicate tokens and duplicate combatants count once', () => {
  const tokens = [
    token('kaelen', 0, 0, { characterId: 'ch-kaelen', combatantId: null }),
    token('kaelen-again', 0, 0, { characterId: 'ch-kaelen', combatantId: null }),
    token('kaelen-combatant', 1, 0, { combatantId: 'c-kaelen' }),
  ];
  const combatants = [
    combatant('c-kaelen', { characterId: 'ch-kaelen' }),
    combatant('c-kaelen', { characterId: 'ch-kaelen' }),
  ];
  assert.deepEqual(areaTargets({ area: cube(), tokens, combatants, grid, map }), {
    targetIds: ['c-kaelen'],
    total: 1,
  });
});

test('creature sizes hit by any occupied square, including only the edge of a large one', () => {
  const edge = { shape: 'cube' as const, size: 1.5, width: 1.5, x: 100, y: 100, angle: 0 };
  const sizes: Size[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
  for (const size of sizes) {
    const tokens = [token('t', 0, 0, { x: 100, y: 100, size })];
    const result = areaTargets({ area: edge, tokens, combatants: [combatant('cb-t')], grid, map });
    if (size === 'tiny' || size === 'small' || size === 'medium') {
      assert.deepEqual(result.targetIds, ['cb-t'], `${size} at the junction takes square 10,10`);
    } else {
      assert.deepEqual(result.targetIds, ['cb-t'], `${size} edge touches the area`);
    }
  }
  const largeBeside = [token('t', 0, 0, { x: 120, y: 120, size: 'large' })];
  assert.deepEqual(areaTargets({ area: edge, tokens: largeBeside, combatants: [combatant('cb-t')], grid, map }), {
    targetIds: [],
    total: 0,
  });
});

test('the area hits a token on the map edge and takes no one off the map', () => {
  const tokens = [
    token('top-left', 0, 0, { x: 0, y: 0 }),
    token('bottom-right', 0, 0, { x: map.width, y: map.height }),
    token('off-left', -2, 0),
    token('off-top', 0, -2),
    token('off-right', 100, 99),
    token('off-bottom', 99, 100),
  ];
  const combatants = tokens.map(({ id }) => combatant(`cb-${id}`));
  assert.deepEqual(areaTargets({ area: cube(3, 0, 0), tokens, combatants, grid, map }).targetIds, ['cb-top-left']);
  assert.deepEqual(areaTargets({ area: cube(3, 980, 980), tokens, combatants, grid, map }).targetIds, ['cb-bottom-right']);
});

test('above the limit the first ones in the given order are chosen and the total is kept', () => {
  const tokens: AreaTargetToken[] = [];
  const combatants: AreaTargetCombatant[] = [];
  for (let index = 0; index < 24; index += 1) {
    const id = `c-${String(index).padStart(2, '0')}`;
    tokens.push(token(id, index % 6, Math.floor(index / 6), { combatantId: id }));
    combatants.push(combatant(id));
  }
  const result = areaTargets({ area: cube(15), tokens, combatants, grid, map });
  assert.equal(result.total, 24);
  assert.deepEqual(result.targetIds, combatants.slice(0, 20).map(({ id }) => id));
  assert.deepEqual(areaTargets({ area: cube(15), tokens, combatants, grid, map, limit: 3 }), {
    targetIds: ['c-00', 'c-01', 'c-02'],
    total: 24,
    hitIds: combatants.map(({ id }) => id),
  });
});

test('a following area counts from its token and its edge; a missing anchor hits no one', () => {
  const tokens = [
    token('anchor', 0, 0, { x: 505, y: 505, size: 'medium' }),
    token('near', 0, 0, { x: 505, y: 535 }),
    token('far', 0, 0, { x: 505, y: 565 }),
  ];
  const combatants = [combatant('cb-anchor'), combatant('cb-near'), combatant('cb-far')];
  const area = { shape: 'sphere' as const, size: 4.5, width: 1.5, x: 0, y: 0, angle: 0, anchorTokenId: 'anchor' };
  assert.deepEqual(areaTargets({ area, tokens, combatants, grid, map }).targetIds, ['cb-anchor', 'cb-near']);
  assert.deepEqual(areaTargets({ area: { ...area, anchorTokenId: 'missing' }, tokens, combatants, grid, map }), {
    targetIds: [],
    total: 0,
  });
});

test('without a grid an area preselects no one, leaving the manual list', () => {
  const off = { ...grid, enabled: false };
  assert.deepEqual(areaTargets({ area: cube(), tokens: [token('t', 0, 0)], combatants: [combatant('cb-t')], grid: off, map }), {
    targetIds: [],
    total: 0,
  });
});

const tokenWithLook = (fields: Partial<TokenView> & Pick<TokenView, 'id' | 'kind' | 'x' | 'y'>): TokenView => ({
  name: fields.id, size: 'medium', avatarUrl: null, vitality: 'up', initials: fields.id.slice(0, 1).toUpperCase(),
  characterId: null, combatantId: fields.kind === 'combatant' ? `cb-${fields.id}` : null, encounterId: null,
  statblockId: null, ownerId: null, hidden: false, combatantHidden: false, movingBy: null, reach: null, ...fields,
});

test('visibility: a player gets only what they see, with no count of the hidden or fogged; the master sees all', () => {
  const fog: SceneFog = { enabled: true, revealed: [[[[0, 0], [100, 0], [100, 200], [0, 200], [0, 0]]]] };
  const tokens = [
    tokenWithLook({ id: 'visible', kind: 'combatant', combatantId: 'cb-visible', ...at(5, 5) }),
    tokenWithLook({ id: 'hidden', kind: 'combatant', combatantId: 'cb-hidden', hidden: true, ...at(6, 6) }),
    tokenWithLook({ id: 'fogged', kind: 'combatant', combatantId: 'cb-fogged', ...at(14, 14) }),
    tokenWithLook({ id: 'ally', kind: 'character', characterId: 'ch-ally', ...at(15, 5) }),
    tokenWithLook({ id: 'attacker', kind: 'character', characterId: 'ch-attacker', ...at(4, 4) }),
  ];
  const combatants = [
    combatant('cb-visible'),
    combatant('cb-hidden'),
    combatant('cb-fogged'),
    combatant('cb-ally', { characterId: 'ch-ally' }),
    combatant('cb-attacker', { characterId: 'ch-attacker' }),
  ];
  const area = { shape: 'sphere' as const, size: 36, width: 1.5, x: 100, y: 100, angle: 0 };
  const projectedTokens = (role: 'master' | 'player') => tokens
    .filter((candidate) => isTokenVisible(candidate, role, fog))
    .filter((candidate) => role === 'master' || candidate.id !== 'hidden');
  const playerCombatants = combatants.filter((candidate) => candidate.id !== 'cb-hidden');
  const player = areaTargets({
    area,
    tokens: projectedTokens('player'),
    combatants: playerCombatants,
    grid,
    map: { width: 200, height: 200 },
    attacker: { characterId: 'ch-attacker', combatantId: 'cb-attacker' },
  });
  assert.deepEqual(player, { targetIds: ['cb-visible', 'cb-ally'], total: 2 });
  const master = areaTargets({
    area,
    tokens: projectedTokens('master'),
    combatants,
    grid,
    map: { width: 200, height: 200 },
    attacker: { characterId: 'ch-attacker', combatantId: 'cb-attacker' },
  });
  assert.deepEqual(master, { targetIds: ['cb-visible', 'cb-hidden', 'cb-fogged', 'cb-ally'], total: 4 });
});
