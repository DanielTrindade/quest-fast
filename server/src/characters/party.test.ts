import test from 'node:test';
import assert from 'node:assert/strict';
import type { CharacterResponse, PartyMember, PartyResponse } from '@quest-fast/shared';
import { body } from '../testing.ts';
import { createEncounter, encounterOf, runningEncounter, send, setup, sheet, type Setup } from '../combat/test-setup.ts';

/** The master's group panel (#185): who may read it, and which numbers it gives. */

async function partyOf(s: Setup): Promise<PartyMember[]> {
  const response = await s.master(`${s.root}/party`);
  assert.equal(response.status, 200, await response.clone().text());
  return (await body<PartyResponse>(response)).party;
}

async function memberOf(s: Setup, name: string): Promise<PartyMember> {
  const found = (await partyOf(s)).find((member) => member.name === name);
  assert.ok(found, `${name} is in the party`);
  return found;
}

const SHIELD_OF_FAITH = { name: 'Escudo da Fé', modifiers: { ac: { mode: 'add', value: 2 } }, duration: 'encounter' };
const AID = { name: 'Auxílio', modifiers: { hpMax: 5 }, duration: 'none' };

test('a player cannot read the group panel, and a non-member gets 404', async () => {
  const s = await setup();
  const refused = await s.player(`${s.root}/party`);
  assert.equal(refused.status, 403);
  assert.deepEqual(Object.keys(await body<Record<string, unknown>>(refused)), ['error']);
  assert.equal((await s.outsider(`${s.root}/party`)).status, 404);
  assert.equal((await s.app.app.request(`${s.root}/party`)).status, 401);
});

test('the list the whole table reads does not carry the panel\'s fields', async () => {
  const s = await setup();
  const { characters } = await body<{ characters: Record<string, unknown>[] }>(await s.player(`${s.root}/characters`));
  assert.equal(characters.length, 2);
  for (const character of characters) {
    for (const field of ['passivePerception', 'conditions', 'concentrating', 'heroicInspiration']) {
      assert.equal(field in character, false, field);
    }
  }
});

test('the panel reads each sheet: passive perception, conditions, concentration and inspiration', async () => {
  const s = await setup();
  // Level 3, Wisdom 12: 10 + 1, then +2 for the proficiency and +3 for the adjustment.
  assert.equal((await memberOf(s, 'Kaelen')).passivePerception, 11);
  const edited = await send(s.player, `${s.root}/characters/${s.kaelen.id}`, 'PATCH', {
    ...sheet('Kaelen'), skills: ['perception'], passivePerceptionBonus: 3,
  });
  assert.equal(edited.status, 200, await edited.clone().text());
  const conditions = [{ condition: 'exhaustion', level: 2 }, { condition: 'poisoned' }];
  const state = await send(s.player, `${s.root}/characters/${s.kaelen.id}/state`, 'PATCH', {
    hpCurrent: 9, hpTemp: 4, heroicInspiration: true, concentrating: true, conditions,
  });
  assert.equal(state.status, 200, await state.clone().text());

  assert.deepEqual(await memberOf(s, 'Kaelen'), {
    id: s.kaelen.id,
    name: 'Kaelen',
    class: 'Ladino',
    level: 3,
    ownerId: s.kaelen.ownerId,
    ownerName: 'Rafael Costa',
    avatarUrl: null,
    acBase: 15,
    ac: 15,
    hpMax: 24,
    hpCurrent: 9,
    hpTemp: 4,
    passivePerception: 16,
    conditions,
    concentrating: true,
    heroicInspiration: true,
  });
});

test('only the active character of each player is listed', async () => {
  const s = await setup();
  const reserve = (await body<CharacterResponse>(await send(s.player, `${s.root}/characters`, 'POST', sheet('Reserva')))).character;
  const activated = await send(s.player, `${s.root}/characters/${reserve.id}/activate`, 'POST');
  assert.equal(activated.ok, true, await activated.clone().text());
  assert.deepEqual((await partyOf(s)).map(({ name }) => name).sort(), ['Mira', 'Reserva']);
});

test('armor class, hit point maximum and condition rounds follow the running fight only', async () => {
  const s = await setup();
  const { path, id } = await runningEncounter(s);
  for (const effect of [SHIELD_OF_FAITH, AID]) {
    await encounterOf(await send(s.master, `${path}/combatants/${id('Kaelen')}/effects`, 'POST', effect));
  }
  await encounterOf(await send(s.master, `${path}/combatants/${id('Mira')}/conditions/poisoned`, 'PUT', { roundsLeft: 3 }));
  // Another encounter in preparation, with the same character, changes nothing.
  const next = await createEncounter(s, 'Emboscada na ponte');
  await encounterOf(await send(s.master, `${s.base}/${next.id}/combatants`, 'POST', { source: 'character', characterId: s.kaelen.id }), 201);

  const kaelen = await memberOf(s, 'Kaelen');
  assert.deepEqual([kaelen.acBase, kaelen.ac, kaelen.hpMax, kaelen.hpCurrent], [15, 17, 29, 29]);
  const mira = await memberOf(s, 'Mira');
  assert.deepEqual(mira.conditions, [{ condition: 'poisoned', roundsLeft: 3 }]);
  assert.deepEqual([mira.acBase, mira.ac, mira.hpMax, mira.hpCurrent], [15, 15, 24, 24]);

  await encounterOf(await send(s.master, `${path}/end`, 'POST'));
  const after = await memberOf(s, 'Kaelen');
  assert.deepEqual([after.acBase, after.ac, after.hpMax, after.hpCurrent], [15, 15, 24, 24]);
});

test('the panel of one campaign never lists another\'s characters', async () => {
  const s = await setup();
  const other = await body<{ id: string }>(await send(s.master, '/api/campaigns', 'POST', { name: 'Outra mesa' }));
  const response = await s.master(`/api/campaigns/${other.id}/party`);
  assert.deepEqual(await body<PartyResponse>(response), { party: [] });
});
