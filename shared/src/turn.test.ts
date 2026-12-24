import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SQUARE_METERS,
  attackArea,
  attackSpend,
  classAttacksPerAction,
  defaultAttackCost,
  effectiveSpeed,
  formatMeters,
  freshTurn,
  grantAction,
  isAttackCost,
  isAttacksPerAction,
  metersBetweenTokens,
  movementCost,
  movementLeft,
  reachArea,
  refundTurn,
  spendMovement,
  spendTurn,
  speedFromText,
  squaresBetween,
  squaresBetweenTokens,
  squaresFor,
  type TurnBudget,
} from './turn.ts';
import type { GridSettings } from './battlefield.ts';

const CELL = 50;
const GRID = { cellSize: CELL };
const MAP = { width: 40 * CELL, height: 40 * CELL };
const at = (column: number, row: number) => ({ x: (column + 0.5) * CELL, y: (row + 0.5) * CELL });

function spent(result: ReturnType<typeof spendTurn>): TurnBudget {
  if (!result.ok) assert.fail(result.error);
  return result.budget;
}

test('every square costs 1.5 m, diagonals included', () => {
  assert.equal(squaresBetween(at(0, 0), at(3, 0), GRID), 3);
  assert.equal(squaresBetween(at(0, 0), at(3, 3), GRID), 3);
  assert.equal(squaresBetween(at(0, 0), at(3, 2), GRID), 3);
  assert.equal(movementCost(at(2, 2), at(0, 7), GRID), 5 * SQUARE_METERS);
  assert.equal(movementCost(at(4, 4), at(4, 4), GRID), 0);
});

test('a position off the centre counts the square it lies in', () => {
  assert.equal(squaresBetween(at(0, 0), { x: at(2, 0).x + 10, y: at(0, 0).y - 12 }, GRID), 2);
  // The grid's offset moves where squares start.
  assert.equal(squaresBetween({ x: 5, y: 5 }, { x: 15, y: 5 }, { cellSize: 20, offsetX: 10, offsetY: 0 }), 1);
});

test('a path split into small steps costs every square it enters, never less', () => {
  // Thirty steps of 9 px on a 20 px grid, without snapping: from square 0 to square 14.
  const grid = { cellSize: 20 };
  let at = { x: 10, y: 10 };
  let squares = 0;
  for (let step = 0; step < 30; step += 1) {
    const next = { x: at.x + 9, y: at.y };
    squares += squaresBetween(at, next, grid);
    at = next;
  }
  assert.equal(squares, squaresBetween({ x: 10, y: 10 }, at, grid));
  assert.equal(squares, 14);
});

test('a large token on a junction moves whole squares', () => {
  assert.equal(squaresBetween({ x: 2 * CELL, y: 2 * CELL }, { x: 4 * CELL, y: 2 * CELL }, GRID), 2);
});

test('movement charges the displacement of a large creature, never its four squares', () => {
  assert.equal(movementCost({ x: 2 * CELL, y: 2 * CELL }, { x: 3 * CELL, y: 2 * CELL }, GRID), SQUARE_METERS);
  assert.equal(movementCost({ x: 2 * CELL, y: 2 * CELL }, { x: 3 * CELL, y: 3 * CELL }, GRID), SQUARE_METERS);
});

test('the distance between tokens is between their nearest occupied squares, diagonals included', () => {
  const grid: GridSettings = { enabled: true, cellSize: CELL, offsetX: 0, offsetY: 0, snap: true, opacity: 0.6 };
  const medium = (column: number, row: number) => ({ ...at(column, row), size: 'medium' as const });
  assert.equal(squaresBetweenTokens(medium(0, 0), medium(3, 2), grid, MAP), 3);
  assert.equal(squaresBetweenTokens(medium(0, 0), medium(3, 3), grid, MAP), 3);
  assert.equal(metersBetweenTokens(medium(0, 0), medium(3, 2), grid, MAP), 3 * SQUARE_METERS);
  // Adjacent is one square; diagonal neighbours count the same as side by side.
  assert.equal(squaresBetweenTokens(medium(0, 0), medium(1, 0), grid, MAP), 1);
  assert.equal(squaresBetweenTokens(medium(0, 0), medium(1, 1), grid, MAP), 1);
  // Overlapping tokens are zero squares apart.
  assert.equal(squaresBetweenTokens(medium(0, 0), medium(0, 0), grid, MAP), 0);
});

test('larger tokens measure from the whole footprint: edge, diagonal and overlap', () => {
  const grid: GridSettings = { enabled: true, cellSize: CELL, offsetX: 0, offsetY: 0, snap: true, opacity: 0.6 };
  const large = { x: 2 * CELL, y: 2 * CELL, size: 'large' as const };
  const huge = { ...at(5, 5), size: 'huge' as const };
  const gargantuan = { x: 4 * CELL, y: 4 * CELL, size: 'gargantuan' as const };
  // Large covers columns 1–2, rows 1–2: the medium right beside its edge is adjacent.
  assert.equal(squaresBetweenTokens(large, { ...at(3, 2), size: 'medium' }, grid, MAP), 1);
  assert.equal(squaresBetweenTokens(large, { ...at(3, 3), size: 'medium' }, grid, MAP), 1);
  assert.equal(squaresBetweenTokens(large, { ...at(4, 2), size: 'medium' }, grid, MAP), 2);
  assert.equal(squaresBetweenTokens(large, { ...at(1, 1), size: 'medium' }, grid, MAP), 0);
  // Huge 3 × 3 (columns 4–6, rows 4–6) and Gargantuan 4 × 4 (columns 2–5, rows 2–5).
  assert.equal(squaresBetweenTokens(huge, { ...at(7, 5), size: 'medium' }, grid, MAP), 1);
  assert.equal(squaresBetweenTokens(huge, { ...at(8, 5), size: 'medium' }, grid, MAP), 2);
  assert.equal(squaresBetweenTokens(gargantuan, { ...at(6, 2), size: 'medium' }, grid, MAP), 1);
  assert.equal(squaresBetweenTokens(gargantuan, { ...at(6, 6), size: 'medium' }, grid, MAP), 1);
});

test('distance off the grid fitting still uses the snapped squares, never four of them', () => {
  const grid: GridSettings = { enabled: true, cellSize: CELL, offsetX: 0, offsetY: 0, snap: true, opacity: 0.6 };
  // A medium token on the junction at (2, 2) snaps to the centre of cell (2, 2).
  assert.equal(squaresBetweenTokens({ x: 2 * CELL, y: 2 * CELL, size: 'medium' }, { ...at(3, 2), size: 'medium' }, grid, MAP), 1);
});

test('without a grid the distance between tokens is unknown', () => {
  const grid: GridSettings = { enabled: false, cellSize: CELL, offsetX: 0, offsetY: 0, snap: true, opacity: 0.6 };
  assert.equal(squaresBetweenTokens({ ...at(0, 0), size: 'medium' }, { ...at(2, 0), size: 'medium' }, grid, MAP), null);
  assert.equal(metersBetweenTokens({ ...at(0, 0), size: 'medium' }, { ...at(2, 0), size: 'medium' }, grid, MAP), null);
});

test('the metres left cover whole squares only', () => {
  assert.equal(squaresFor(9), 6);
  assert.equal(squaresFor(4.5), 3);
  assert.equal(squaresFor(4), 2);
  assert.equal(squaresFor(0), 0);
  // 0.1 + 0.2 style: 3 × 1.5 summed in floating point is still three squares.
  assert.equal(squaresFor(1.5 + 1.5 + 1.5), 3);
});

test('the reach covers the whole area the movement left can reach, not just the next squares', () => {
  const map = { width: 40 * CELL, height: 40 * CELL };
  // 9 m from the middle of square (20, 20): six squares each way, a 13 × 13 block.
  const area = reachArea({ ...at(20, 20), size: 'medium' }, 9, { cellSize: CELL }, map);
  assert.equal(area.squares, 6);
  assert.deepEqual([area.left, area.top, area.right, area.bottom], [14 * CELL, 14 * CELL, 27 * CELL, 27 * CELL]);
  assert.equal((area.right - area.left) / CELL, 13);
});

test('a large creature reaches from its whole footprint, and the reach stops at the map edge', () => {
  const map = { width: 10 * CELL, height: 10 * CELL };
  // A large token (2 × 2) sits on the junction of its four squares.
  const area = reachArea({ x: 2 * CELL, y: 2 * CELL, size: 'large' }, 4.5, { cellSize: CELL }, map);
  assert.deepEqual([area.left, area.top, area.right, area.bottom], [0, 0, 6 * CELL, 6 * CELL]);
});

test('a tiny creature reaches from one whole square, not half of one', () => {
  const map = { width: 40 * CELL, height: 40 * CELL };
  const area = reachArea({ ...at(20, 20), size: 'tiny' }, 1.5, { cellSize: CELL }, map);
  assert.deepEqual([area.left, area.top, area.right, area.bottom], [19 * CELL, 19 * CELL, 22 * CELL, 22 * CELL]);
});

test('the reach of a medium token on a junction grows from one square', () => {
  const grid: GridSettings = { enabled: true, cellSize: CELL, offsetX: 0, offsetY: 0, snap: true, opacity: 0 };
  const map = { width: 10 * CELL, height: 10 * CELL };
  // Medium token on the junction at (2, 2): snaps to the centre of cell (2, 2).
  const area = reachArea({ x: 2 * CELL, y: 2 * CELL, size: 'medium' }, 0, grid, map);
  assert.deepEqual([area.left, area.top, area.right, area.bottom], [2 * CELL, 2 * CELL, 3 * CELL, 3 * CELL]);
});

test('an even-sized creature off the fitting is only shown moves its movement pays for', () => {
  const map = { width: 40 * CELL, height: 40 * CELL };
  const grid: GridSettings = { enabled: true, cellSize: CELL, offsetX: 0, offsetY: 0, snap: true, opacity: 0 };
  for (const [size, half] of [['large', 1], ['gargantuan', 2]] as const) {
    for (const fraction of [0, 0.25, 0.5, 0.75]) {
      const from = { x: (10 + fraction) * CELL, y: (10 + fraction) * CELL };
      const area = reachArea({ ...from, size }, SQUARE_METERS, grid, map);
      // The junctions whose footprint touches each side of the reach.
      const nearest = { x: area.left + half * CELL, y: area.top + half * CELL };
      const farthest = { x: area.right - half * CELL, y: area.bottom - half * CELL };
      assert.equal(movementCost(from, nearest, grid), SQUARE_METERS, `${size} ${fraction} back`);
      assert.equal(movementCost(from, farthest, grid), SQUARE_METERS, `${size} ${fraction} ahead`);
    }
  }
});

test('an attack reaches from the squares the token occupies, also at the edge of the map', () => {
  const map = { width: 10 * CELL, height: 10 * CELL };
  const grid: GridSettings = { enabled: true, cellSize: CELL, offsetX: 0, offsetY: 0, snap: true, opacity: 0 };
  const box = (token: Parameters<typeof attackArea>[0], on = grid) => {
    const { left, top, right, bottom } = attackArea(token, SQUARE_METERS, on, map);
    return [left / CELL, top / CELL, right / CELL, bottom / CELL];
  };
  assert.deepEqual(box({ x: 3.5 * CELL, y: 4 * CELL, size: 'large' }), [2, 2, 6, 6]);
  assert.deepEqual(box({ x: 10 * CELL, y: 2.5 * CELL, size: 'medium' }), [8, 1, 10, 4]);
  // Without a grid, around the centre.
  assert.deepEqual(box({ x: 4 * CELL, y: 4 * CELL, size: 'large' }, { ...grid, enabled: false }), [2, 2, 6, 6]);
});

test('metres are written the Brazilian way', () => {
  assert.equal(formatMeters(4.5), '4,5 m');
  assert.equal(formatMeters(9), '9 m');
});

test('the walking speed comes from the first number of the bestiary text', () => {
  assert.equal(speedFromText('9 m, voo 18 m'), 9);
  assert.equal(speedFromText('7,5 m'), 7.5);
  assert.equal(speedFromText('12 metros, escalada 6 m'), 12);
  assert.equal(speedFromText('30 ft., fly 60 ft.'), 9);
  assert.equal(speedFromText('40 pés'), 12);
  assert.equal(speedFromText('9'), 9);
  assert.equal(speedFromText(''), null);
  assert.equal(speedFromText('voa muito rápido'), null);
});

test('Grappled, Restrained, Paralyzed, Petrified and Unconscious hold the speed at 0; each Exhaustion level takes 1.5 m', () => {
  assert.equal(effectiveSpeed(9, []), 9);
  assert.equal(effectiveSpeed(9, [{ condition: 'grappled' }]), 0);
  assert.equal(effectiveSpeed(9, [{ condition: 'restrained', roundsLeft: 2 }]), 0);
  for (const condition of ['paralyzed', 'petrified', 'unconscious'] as const) {
    assert.equal(effectiveSpeed(9, [{ condition }]), 0, condition);
  }
  // Stunned does not touch the speed in 2024.
  assert.equal(effectiveSpeed(9, [{ condition: 'stunned' }]), 9);
  assert.equal(effectiveSpeed(9, [{ condition: 'exhaustion', level: 2 }]), 6);
  assert.equal(effectiveSpeed(3, [{ condition: 'exhaustion', level: 6 }]), 0);
  assert.equal(effectiveSpeed(9, [{ condition: 'prone' }]), 9);
});

test('Extra Attack follows the class and level on the sheet', () => {
  assert.equal(classAttacksPerAction('Guerreiro', '', 4), 1);
  assert.equal(classAttacksPerAction('Guerreiro', '', 5), 2);
  assert.equal(classAttacksPerAction('guerreira', '', 11), 3);
  assert.equal(classAttacksPerAction('Fighter', '', 20), 4);
  for (const name of ['Bárbaro', 'Monge', 'Paladino', 'Patrulheiro', 'Ranger']) {
    assert.equal(classAttacksPerAction(name, '', 5), 2, name);
    assert.equal(classAttacksPerAction(name, '', 4), 1, name);
  }
  assert.equal(classAttacksPerAction('Bardo', 'Colégio da Bravura', 6), 2);
  assert.equal(classAttacksPerAction('Bardo', 'Colégio das Espadas', 5), 1);
  assert.equal(classAttacksPerAction('Bardo', 'Colégio do Conhecimento', 10), 1);
  assert.equal(classAttacksPerAction('Mago', 'Cantor da Lâmina', 6), 2);
  assert.equal(classAttacksPerAction('Mago', 'Evocação', 20), 1);
  assert.equal(classAttacksPerAction('Ladino', '', 20), 1);
});

test('attacks per action stay in their bounds', () => {
  assert.equal(isAttacksPerAction(1), true);
  assert.equal(isAttacksPerAction(8), true);
  assert.equal(isAttacksPerAction(0), false);
  assert.equal(isAttacksPerAction(2.5), false);
});

test('the first attack spends the action and leaves the Extra Attack owed', () => {
  let turn = spent(spendTurn(freshTurn(), 'attack', 2));
  assert.equal(turn.actionUsed, true);
  assert.equal(turn.attacksLeft, 1);
  turn = spent(spendTurn(turn, 'attack', 2));
  assert.equal(turn.attacksLeft, 0);
  const third = spendTurn(turn, 'attack', 2);
  assert.equal(third.ok, false);
});

test('a granted action allows a second Attack action (Action Surge)', () => {
  let turn = spent(spendTurn(freshTurn(), 'attack', 2));
  turn = spent(spendTurn(turn, 'attack', 2));
  turn = grantAction(turn);
  turn = spent(spendTurn(turn, 'attack', 2));
  assert.equal(turn.extraActions, 0);
  assert.equal(turn.attacksLeft, 1);
});

test('the action, the bonus action and the reaction are spent once each', () => {
  let turn = spent(spendTurn(freshTurn(), 'action', 1));
  assert.equal(spendTurn(turn, 'action', 1).ok, false);
  assert.equal(spendTurn(turn, 'dash', 1).ok, false);
  turn = spent(spendTurn(turn, 'bonusAction', 1));
  assert.equal(spendTurn(turn, 'bonusAction', 1).ok, false);
  turn = spent(spendTurn(turn, 'reaction', 1));
  const again = spendTurn(turn, 'reaction', 1);
  assert.deepEqual(again, { ok: false, error: 'A reação já foi usada nesta rodada.' });
});

test('another action ends an Attack action that still owed attacks', () => {
  let turn = spent(spendTurn(freshTurn(), 'attack', 3));
  turn = grantAction(turn);
  turn = spent(spendTurn(turn, 'action', 3));
  assert.equal(turn.attacksLeft, 0);
});

test('Dash spends the action and adds the speed once more', () => {
  const turn = spent(spendTurn(freshTurn(), 'dash', 1));
  assert.equal(turn.actionUsed, true);
  assert.equal(turn.dashes, 1);
  assert.equal(movementLeft(turn, 9), 18);
});

test('the master gives back what was spent', () => {
  let turn = spent(spendTurn(freshTurn(), 'attack', 2));
  turn = refundTurn(turn, 'action');
  assert.deepEqual([turn.actionUsed, turn.attacksLeft], [false, 0]);
  turn = spent(spendTurn(turn, 'dash', 1));
  turn = refundTurn(turn, 'dash');
  assert.deepEqual([turn.actionUsed, turn.dashes], [false, 0]);
  turn = refundTurn(spent(spendTurn(turn, 'bonusAction', 1)), 'bonusAction');
  turn = refundTurn(spent(spendTurn(turn, 'reaction', 1)), 'reaction');
  assert.deepEqual(turn, freshTurn());
});

test('movement is spent until it runs out, and refused past it', () => {
  let turn = freshTurn();
  const first = spendMovement(turn, 4.5, 9);
  assert.equal(first.ok, true);
  turn = (first as { budget: TurnBudget }).budget;
  assert.equal(movementLeft(turn, 9), 4.5);
  const tooFar = spendMovement(turn, 6, 9);
  assert.deepEqual(tooFar, { ok: false, error: 'O movimento custa 6 m e restam 4,5 m neste turno.' });
  // Three single squares add up to exactly what is left.
  for (let step = 0; step < 3; step += 1) {
    const move = spendMovement(turn, SQUARE_METERS, 9);
    assert.equal(move.ok, true);
    turn = (move as { budget: TurnBudget }).budget;
  }
  assert.equal(movementLeft(turn, 9), 0);
  assert.equal(spendMovement(turn, SQUARE_METERS, 9).ok, false);
  assert.equal(spendMovement(turn, 0, 9).ok, true);
});

test('a speed that dropped below what was walked leaves nothing, never less', () => {
  assert.equal(movementLeft({ dashes: 0, movementUsed: 6 }, 0), 0);
});

test('a row without a cost: an attack roll takes the Attack action, a save the whole action', () => {
  assert.equal(defaultAttackCost('attack'), 'attack');
  assert.equal(defaultAttackCost('save'), 'action');
  assert.equal(isAttackCost('bonusAction'), true);
  assert.equal(isAttackCost('dash'), false);
});

test('a row spends its cost on its own turn and the reaction out of turn', () => {
  assert.equal(attackSpend('bonusAction', true), 'bonusAction');
  assert.equal(attackSpend('action', true), 'action');
  assert.equal(attackSpend('attack', false), 'reaction');
  assert.equal(attackSpend('bonusAction', false), 'reaction');
});

test('a row with the action cost takes the whole action, with no Extra Attack after it', () => {
  const spent = spendTurn(freshTurn(), attackSpend('action', true), 2);
  assert.ok(spent.ok);
  assert.equal(spent.budget.actionUsed, true);
  assert.equal(spent.budget.attacksLeft, 0);
  // Extra Attack is gone: another row of the Attack action has nothing to take.
  assert.equal(spendTurn(spent.budget, attackSpend('attack', true), 2).ok, false);
});

test('a bonus action attack leaves the action and the Extra Attack alone', () => {
  const attacked = spendTurn(freshTurn(), attackSpend('attack', true), 2);
  assert.ok(attacked.ok);
  const offHand = spendTurn(attacked.budget, attackSpend('bonusAction', true), 2);
  assert.ok(offHand.ok);
  assert.equal(offHand.budget.attacksLeft, 1);
  assert.equal(offHand.budget.bonusActionUsed, true);
  assert.equal(spendTurn(offHand.budget, attackSpend('bonusAction', true), 2).ok, false);
});
