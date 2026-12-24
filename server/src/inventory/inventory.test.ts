import test from 'node:test';
import assert from 'node:assert/strict';
import type WebSocket from 'ws';
import { groupItems } from '@quest-fast/db';
import {
  INVENTORY_LIMITS,
  type CharacterResponse,
  type InventoryItemResponse,
  type InventoryResponse,
  type SocketMessage,
} from '@quest-fast/shared';
import { body, createTestServer, signIn } from '../testing.ts';
import { PROFILES, connect, send, setup, sheet, type Request, type Setup } from '../combat/test-setup.ts';

const inventoryOf = async (request: Request, s: Setup): Promise<InventoryResponse['inventory']> => {
  const response = await request(`${s.root}/inventory`);
  assert.equal(response.status, 200, await response.clone().text());
  return (await body<InventoryResponse>(response)).inventory;
};

const addItem = async (request: Request, s: Setup, item: Record<string, unknown> = {}) => {
  const response = await send(request, `${s.root}/inventory/items`, 'POST', { name: 'Poção de cura', quantity: 2, note: 'Vermelha', ...item });
  assert.equal(response.status, 201, await response.clone().text());
  return (await body<InventoryItemResponse>(response)).item;
};

const transfer = (request: Request, s: Setup, payload: Record<string, unknown>) =>
  send(request, `${s.root}/inventory/transfer`, 'POST', payload);

test('a non-member gets 404 to read and write the inventory', async () => {
  const s = await setup();
  const item = await addItem(s.master, s);
  assert.equal((await s.outsider(`${s.root}/inventory`)).status, 404);
  for (const [method, path, payload] of [
    ['POST', '/inventory/items', { name: 'Corda', quantity: 1 }],
    ['PATCH', `/inventory/items/${item.id}`, { quantity: 3 }],
    ['DELETE', `/inventory/items/${item.id}`, {}],
    ['POST', '/inventory/coins', { delta: { gp: 1 } }],
    ['POST', '/inventory/transfer', { kind: 'item', itemId: item.id, quantity: 1, direction: 'toChest' }],
  ] as const) {
    assert.equal((await send(s.outsider, `${s.root}${path}`, method, payload)).status, 404, `${method} ${path}`);
  }
});

test('every member reads and edits the group chest; the inventory is shared', async () => {
  const s = await setup();
  assert.deepEqual(await inventoryOf(s.master, s), { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] });

  const potion = await addItem(s.master, s, { name: '  Poção de cura  ', quantity: 3, note: '  Vermelha  ' });
  assert.deepEqual(potion, { id: potion.id, characterId: null, name: 'Poção de cura', quantity: 3, note: 'Vermelha' });
  const rope = await addItem(s.player, s, { name: 'Corda', quantity: 1, note: '' });
  const edited = await send(s.otherPlayer, `${s.root}/inventory/items/${potion.id}`, 'PATCH', { quantity: 2, quantityFrom: 3, note: 'Azul' });
  assert.equal(edited.status, 200);
  assert.deepEqual((await body<InventoryItemResponse>(edited)).item, { ...potion, quantity: 2, note: 'Azul' });

  const seen = await inventoryOf(s.player, s);
  assert.deepEqual(seen.items.map((item) => [item.id, item.name, item.quantity, item.note]).sort(), [
    [potion.id, 'Poção de cura', 2, 'Azul'],
    [rope.id, 'Corda', 1, ''],
  ].sort());

  assert.equal((await send(s.player, `${s.root}/inventory/items/${rope.id}`, 'DELETE')).status, 204);
  assert.deepEqual((await inventoryOf(s.master, s)).items.map((item) => item.id), [potion.id]);
  assert.equal((await send(s.player, `${s.root}/inventory/items/${rope.id}`, 'DELETE')).status, 404);
});

test('item fields, quantity and the number of items have limits', async () => {
  const s = await setup();
  for (const invalid of [
    { name: '', quantity: 1 },
    { name: 'x', quantity: 0 },
    { name: 'x', quantity: 1.5 },
    { name: 'x', quantity: INVENTORY_LIMITS.quantity.max + 1 },
    { name: 'x', quantity: 1, note: 'n'.repeat(INVENTORY_LIMITS.note + 1) },
    { name: 'x', quantity: 1, characterId: '' },
  ]) {
    const response = await send(s.master, `${s.root}/inventory/items`, 'POST', invalid);
    assert.equal(response.status, 422, JSON.stringify(invalid));
    assert.ok((await body<{ error: string }>(response)).error);
  }
  const item = await addItem(s.master, s, { quantity: INVENTORY_LIMITS.quantity.max });
  assert.equal((await send(s.master, `${s.root}/inventory/items/${item.id}`, 'PATCH', {})).status, 422);
  assert.equal((await send(s.master, `${s.root}/inventory/items/${item.id}`, 'PATCH', { quantity: 0, quantityFrom: item.quantity })).status, 422);
  const renamed = await send(s.master, `${s.root}/inventory/items/${item.id}`, 'PATCH', { note: 'Cheia' });
  assert.equal(renamed.status, 200);
  assert.equal((await body<InventoryItemResponse>(renamed)).item.quantity, INVENTORY_LIMITS.quantity.max);

  const at = new Date();
  s.app.db
    .insert(groupItems)
    .values(Array.from({ length: INVENTORY_LIMITS.itemsPerCampaign - 1 }, (_, i) => ({
      id: `bulk-${i}`,
      campaignId: s.campaign.id,
      name: `Item ${i}`,
      quantity: 1,
      createdAt: at,
      updatedAt: at,
    })))
    .run();
  const refused = await send(s.master, `${s.root}/inventory/items`, 'POST', { name: 'Extra', quantity: 1 });
  assert.equal(refused.status, 409);
  assert.match((await body<{ error: string }>(refused)).error, /limite/);
});

test('a partial transfer splits the item and a full transfer moves the same row', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { name: 'Poção de cura', quantity: 5, note: 'Vermelha' });

  const first = await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 2, direction: 'toCharacter', characterId: s.kaelen.id });
  assert.equal(first.status, 200, await first.clone().text());
  const afterSplit = await inventoryOf(s.otherPlayer, s);
  assert.equal(afterSplit.items.length, 2);
  const left = afterSplit.items.find((entry) => entry.characterId === null)!;
  const taken = afterSplit.items.find((entry) => entry.characterId === s.kaelen.id)!;
  assert.deepEqual([left.id, left.name, left.quantity, left.note], [item.id, 'Poção de cura', 3, 'Vermelha']);
  assert.deepEqual([taken.name, taken.quantity, taken.note], ['Poção de cura', 2, 'Vermelha']);
  assert.notEqual(taken.id, left.id);

  const rest = await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 3, direction: 'toCharacter', characterId: s.kaelen.id });
  assert.equal(rest.status, 200);
  const afterMove = await inventoryOf(s.player, s);
  assert.equal(afterMove.items.filter((entry) => entry.characterId === null).length, 0);
  assert.equal(afterMove.items.length, 2);
  assert.deepEqual(
    afterMove.items.map((entry) => [entry.id === item.id ? 'left' : 'taken', entry.characterId, entry.quantity]).sort(),
    [['left', s.kaelen.id, 3], ['taken', s.kaelen.id, 2]],
  );

  const back = await transfer(s.player, s, { kind: 'item', itemId: taken.id, quantity: 2, direction: 'toChest' });
  assert.equal(back.status, 200);
  const afterReturn = await inventoryOf(s.master, s);
  assert.equal(afterReturn.items.find((entry) => entry.id === taken.id)?.characterId, null);
  assert.equal(afterReturn.items.find((entry) => entry.id === taken.id)?.quantity, 2);
  assert.equal(afterReturn.items.find((entry) => entry.id === item.id)?.characterId, s.kaelen.id);
});

test('moving more than the chest or the sheet holds is refused and changes nothing', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { quantity: 3 });
  const tooMany = await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 4, direction: 'toCharacter', characterId: s.kaelen.id });
  assert.equal(tooMany.status, 409);
  assert.deepEqual((await inventoryOf(s.master, s)).items, [item]);

  await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 2, direction: 'toCharacter', characterId: s.kaelen.id });
  const taken = (await inventoryOf(s.master, s)).items.find((entry) => entry.characterId === s.kaelen.id)!;
  const before = await inventoryOf(s.master, s);
  const missing = await transfer(s.player, s, { kind: 'item', itemId: taken.id, quantity: 3, direction: 'toChest' });
  assert.equal(missing.status, 409);
  assert.deepEqual(await inventoryOf(s.master, s), before);

  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: taken.id, quantity: 2, direction: 'toChest' })).status, 200);
  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: taken.id, quantity: 1, direction: 'toChest' })).status, 409);
  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 2, direction: 'toCharacter', characterId: s.kaelen.id })).status, 409);
});

test('only the owner of a character moves items to or from its sheet; editing the chest does not grant that', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { quantity: 2 });
  assert.equal((await transfer(s.otherPlayer, s, { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: s.kaelen.id })).status, 403);
  assert.equal((await transfer(s.master, s, { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: s.kaelen.id })).status, 403);
  assert.equal((await send(s.master, `${s.root}/inventory/items`, 'POST', { name: 'Anel', quantity: 1, characterId: s.kaelen.id })).status, 403);
  assert.equal((await send(s.otherPlayer, `${s.root}/inventory/items`, 'POST', { name: 'Anel', quantity: 1, characterId: s.kaelen.id })).status, 403);

  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: s.kaelen.id })).status, 200);
  const onSheet = (await inventoryOf(s.master, s)).items.find((entry) => entry.characterId === s.kaelen.id)!;
  for (const request of [s.master, s.otherPlayer]) {
    assert.equal((await send(request, `${s.root}/inventory/items/${onSheet.id}`, 'PATCH', { quantity: 9 })).status, 403);
    assert.equal((await send(request, `${s.root}/inventory/items/${onSheet.id}`, 'DELETE')).status, 403);
    assert.equal((await transfer(request, s, { kind: 'item', itemId: onSheet.id, quantity: 1, direction: 'toChest' })).status, 403);
  }
  assert.equal((await send(s.player, `${s.root}/inventory/items/${onSheet.id}`, 'PATCH', { note: 'Minha' })).status, 200);
  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: onSheet.id, quantity: 1, direction: 'toChest' })).status, 200);

  const otherItem = await addItem(s.player, s, { name: 'Escudo', quantity: 1, characterId: s.kaelen.id });
  assert.equal(otherItem.characterId, s.kaelen.id);
  assert.equal((await send(s.otherPlayer, `${s.root}/inventory/items/${otherItem.id}`, 'PATCH', { name: 'Outro' })).status, 403);
});

test('a character or item of another campaign is not found, even for its owner', async () => {
  const s = await setup();
  const elsewhere = await body<{ id: string; inviteCode: string }>(await send(s.master, '/api/campaigns', 'POST', { name: 'Outra mesa' }));
  await send(s.player, '/api/campaigns/join', 'POST', { code: elsewhere.inviteCode });
  const foreign = (await body<CharacterResponse>(await send(s.player, `/api/campaigns/${elsewhere.id}/characters`, 'POST', sheet('Forasteiro')))).character;
  const item = await addItem(s.master, s);

  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: foreign.id })).status, 404);
  assert.equal((await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: foreign.id, coins: { gp: 1 } })).status, 404);
  assert.equal((await send(s.player, `${s.root}/inventory/items`, 'POST', { name: 'Anel', quantity: 1, characterId: foreign.id })).status, 404);

  const foreignItem = (await body<InventoryItemResponse>(await send(s.master, `/api/campaigns/${elsewhere.id}/inventory/items`, 'POST', { name: 'Tesouro', quantity: 1 }))).item;
  assert.equal((await send(s.master, `${s.root}/inventory/items/${foreignItem.id}`, 'PATCH', { quantity: 2 })).status, 404);
  assert.equal((await send(s.master, `${s.root}/inventory/items/${foreignItem.id}`, 'DELETE')).status, 404);
  assert.equal((await transfer(s.master, s, { kind: 'item', itemId: foreignItem.id, quantity: 1, direction: 'toChest' })).status, 404);
});

test('chest coins change by delta, never by absolute value, and refuse underflow or overflow', async () => {
  const s = await setup();
  const add = await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 10, sp: 5 } });
  assert.equal(add.status, 200, await add.clone().text());
  assert.deepEqual((await body<InventoryResponse>(add)).inventory.coins, { cp: 0, sp: 5, ep: 0, gp: 10, pp: 0 });
  // Two stale screens both adding gold sum up instead of overwriting each other.
  assert.equal((await send(s.player, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 7 } })).status, 200);
  assert.equal((await send(s.otherPlayer, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 3 } })).status, 200);
  assert.equal((await inventoryOf(s.master, s)).coins.gp, 20);

  for (const body of [{}, { gp: 0 }, { gp: 1.5 }, { gp: '2' }, { gp: 1_000_000 }]) {
    const response = await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: body });
    assert.equal(response.status, 422, JSON.stringify(body));
  }
  const under = await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: -21 } });
  assert.equal(under.status, 409);
  assert.equal((await inventoryOf(s.master, s)).coins.gp, 20);
  assert.equal((await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: -20 } })).status, 200);

  const full = await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { pp: 999_999 } });
  assert.equal(full.status, 200);
  const overflow = await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { pp: 1 } });
  assert.equal(overflow.status, 409);
  assert.equal((await inventoryOf(s.master, s)).coins.pp, 999_999);
});

test('coins move to and from a character sheet in one transaction, bounded by balance and 999.999', async () => {
  const s = await setup();
  await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 100, cp: 2 } });
  const toSheet = await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 40, cp: 2 } });
  assert.equal(toSheet.status, 200, await toSheet.clone().text());
  let inv = (await body<InventoryResponse>(toSheet)).inventory;
  assert.deepEqual([inv.coins.gp, inv.coins.cp], [60, 0]);
  let kaelen = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.deepEqual([kaelen.coins.gp, kaelen.coins.cp], [40, 2]);

  // One denomination short leaves both sides untouched.
  const refused = await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 10, sp: 1 } });
  assert.equal(refused.status, 409);
  inv = await inventoryOf(s.master, s);
  kaelen = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.deepEqual([inv.coins.gp, inv.coins.sp], [60, 0]);
  assert.deepEqual([kaelen.coins.gp, kaelen.coins.sp], [40, 0]);

  assert.equal((await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 61 } })).status, 409);
  assert.equal((await transfer(s.player, s, { kind: 'coins', direction: 'toChest', characterId: s.kaelen.id, coins: { gp: 41 } })).status, 409);
  assert.equal((await transfer(s.otherPlayer, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 1 } })).status, 403);

  assert.equal((await transfer(s.player, s, { kind: 'coins', direction: 'toChest', characterId: s.kaelen.id, coins: { gp: 15 } })).status, 200);
  inv = await inventoryOf(s.master, s);
  kaelen = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.equal(inv.coins.gp, 75);
  assert.equal(kaelen.coins.gp, 25);

  // The sheet near the cap refuses the transfer; nothing is truncated or moved.
  await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 999_924 } });
  assert.equal((await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 999_974 } })).status, 200);
  inv = await inventoryOf(s.master, s);
  kaelen = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.deepEqual([inv.coins.gp, kaelen.coins.gp], [25, 999_999]);
  const before = { chest: inv.coins, sheet: kaelen.coins };
  const overflow = await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 2 } });
  assert.equal(overflow.status, 409);
  const chestOverflow = await transfer(s.player, s, { kind: 'coins', direction: 'toChest', characterId: s.kaelen.id, coins: { gp: 999_975 } });
  assert.equal(chestOverflow.status, 409);
  inv = await inventoryOf(s.master, s);
  kaelen = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.deepEqual(inv.coins, before.chest);
  assert.deepEqual(kaelen.coins, before.sheet);
  assert.equal(before.sheet.gp, 999_999);
});

test('deleting a character returns its items to the chest', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { name: 'Machado', quantity: 1 });
  await addItem(s.player, s, { name: 'Poção', quantity: 2, characterId: s.kaelen.id });
  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: s.kaelen.id })).status, 200);
  assert.equal((await inventoryOf(s.master, s)).items.every((entry) => entry.characterId === s.kaelen.id), true);

  assert.equal((await send(s.player, `${s.root}/characters/${s.kaelen.id}`, 'DELETE')).status, 204);
  const after = await inventoryOf(s.master, s);
  assert.equal(after.items.length, 2);
  assert.equal(after.items.every((entry) => entry.characterId === null), true);
  assert.deepEqual(after.items.map((entry) => [entry.name, entry.quantity]).sort(), [['Machado', 1], ['Poção', 2]]);
});

test('archived campaigns refuse inventory writes with 409 but still show the inventory', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { quantity: 2 });
  await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 5 } });
  await send(s.player, `${s.root}/inventory/items/${item.id}`, 'PATCH', { note: 'Guardada' });
  assert.equal((await send(s.master, `${s.root}/archive`, 'POST')).status, 200);

  for (const [request, method, path, payload] of [
    [s.master, 'POST', '/inventory/items', { name: 'Corda', quantity: 1 }],
    [s.player, 'PATCH', `/inventory/items/${item.id}`, { quantity: 1 }],
    [s.master, 'DELETE', `/inventory/items/${item.id}`, {}],
    [s.player, 'POST', '/inventory/coins', { delta: { gp: 1 } }],
    [s.player, 'POST', '/inventory/transfer', { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: s.kaelen.id }],
    [s.master, 'POST', '/inventory/transfer', { kind: 'coins', direction: 'toCharacter', characterId: s.mira.id, coins: { gp: 1 } }],
  ] as const) {
    const response = await send(request, `${s.root}${path}`, method, payload);
    assert.equal(response.status, 409, `${method} ${path}`);
    assert.deepEqual(await response.json(), { error: 'Esta mesa está arquivada.' });
  }
  const read = await inventoryOf(s.player, s);
  assert.equal(read.items.length, 1);
  assert.equal(read.coins.gp, 5);
});

test('two concurrent moves of the same item move it only once and never duplicate it', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { quantity: 5 });
  const move = { kind: 'item', itemId: item.id, quantity: 3, direction: 'toCharacter', characterId: s.kaelen.id };
  const [first, second] = await Promise.all([transfer(s.player, s, move), transfer(s.player, s, move)]);
  assert.deepEqual([first.status, second.status].sort((a, b) => a - b), [200, 409]);

  const after = await inventoryOf(s.master, s);
  const chest = after.items.filter((entry) => entry.characterId === null);
  const sheetItems = after.items.filter((entry) => entry.characterId === s.kaelen.id);
  assert.equal(chest.reduce((total, entry) => total + entry.quantity, 0), 2);
  assert.equal(sheetItems.reduce((total, entry) => total + entry.quantity, 0), 3);
  assert.equal([...chest, ...sheetItems].reduce((total, entry) => total + entry.quantity, 0), 5);

  const full = await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 2, direction: 'toCharacter', characterId: s.kaelen.id });
  assert.equal(full.status, 200);
  const back = { kind: 'item', itemId: item.id, quantity: 2, direction: 'toChest' };
  const [a, b] = await Promise.all([transfer(s.player, s, back), transfer(s.player, s, back)]);
  assert.deepEqual([a.status, b.status].sort((x, y) => x - y), [200, 409]);
  const total = (await inventoryOf(s.master, s)).items.reduce((sum, entry) => sum + entry.quantity, 0);
  assert.equal(total, 5);
});

test('an edit opened before a transfer never brings the moved quantity back', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { name: 'Flechas', quantity: 10 });
  assert.equal((await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 6, direction: 'toCharacter', characterId: s.kaelen.id })).status, 200);
  const edit = (payload: Record<string, unknown>) => send(s.master, `${s.root}/inventory/items/${item.id}`, 'PATCH', payload);

  assert.equal((await edit({ quantity: 12, quantityFrom: 10 })).status, 409);
  assert.equal((await edit({ quantity: 12 })).status, 422);
  const noted = await edit({ note: 'De prata' });
  assert.equal(noted.status, 200);
  assert.equal((await body<InventoryItemResponse>(noted)).item.quantity, 4);
  assert.equal((await inventoryOf(s.master, s)).items.reduce((sum, entry) => sum + entry.quantity, 0), 10);

  assert.equal((await edit({ quantity: 5, quantityFrom: 4 })).status, 200);
  assert.equal((await edit({ quantity: 5, quantityFrom: 'x' })).status, 422);
});

test('two concurrent coin transfers cannot spend the same coins twice', async () => {
  const s = await setup();
  await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 10 } });
  const move = { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 7 } };
  const [first, second] = await Promise.all([transfer(s.player, s, move), transfer(s.player, s, move)]);
  assert.deepEqual([first.status, second.status].sort((a, b) => a - b), [200, 409]);
  const inv = await inventoryOf(s.master, s);
  const kaelen = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.equal(inv.coins.gp, 3);
  assert.equal(kaelen.coins.gp, 7);
});

test('a partial split at the item limit changes nothing', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { name: 'Moeda antiga', quantity: 2 });
  const at = new Date();
  s.app.db
    .insert(groupItems)
    .values(Array.from({ length: INVENTORY_LIMITS.itemsPerCampaign - 1 }, (_, i) => ({
      id: `limit-${i}`,
      campaignId: s.campaign.id,
      name: `Extra ${i}`,
      quantity: 1,
      createdAt: at,
      updatedAt: at,
    })))
    .run();
  const refused = await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: s.kaelen.id });
  assert.equal(refused.status, 409);
  const after = await inventoryOf(s.master, s);
  assert.deepEqual(after.items.find((entry) => entry.id === item.id), item);
});

test('a sheet edit without coins keeps a transfer made after the form was opened', async () => {
  const s = await setup();
  await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 50 } });
  assert.equal((await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 20 } })).status, 200);

  const edited = await send(s.player, `${s.root}/characters/${s.kaelen.id}`, 'PATCH', { ...sheet('Kaelen'), level: 4, equipment: 'Machado' });
  assert.equal(edited.status, 200, await edited.clone().text());
  const sheetEdited = (await body<CharacterResponse>(edited)).character;
  assert.equal(sheetEdited.level, 4);
  assert.equal(sheetEdited.equipment, 'Machado');
  assert.equal(sheetEdited.coins.gp, 20, 'a form opened before the transfer must not restore the old balance');

  const delta = await send(s.player, `${s.root}/characters/${s.kaelen.id}/state`, 'PATCH', { coinsDelta: { gp: 5 } });
  assert.equal(delta.status, 200, await delta.clone().text());
  assert.equal((await body<CharacterResponse>(delta)).character.coins.gp, 25);

  const both = await send(s.player, `${s.root}/characters/${s.kaelen.id}/state`, 'PATCH', {
    coins: { cp: 0, sp: 0, ep: 0, gp: 1, pp: 0 }, coinsDelta: { gp: 1 },
  });
  assert.equal(both.status, 422);
  const insufficient = await send(s.player, `${s.root}/characters/${s.kaelen.id}/state`, 'PATCH', { coinsDelta: { gp: -26 } });
  assert.equal(insufficient.status, 422);
  const overflow = await send(s.player, `${s.root}/characters/${s.kaelen.id}/state`, 'PATCH', { coinsDelta: { gp: 999_999 } });
  assert.equal(overflow.status, 422);
  const after = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.equal(after.coins.gp, 25);
});

test('a sheet edit sends the coin delta against the balance the form opened with', async () => {
  const s = await setup();
  await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 50 } });
  assert.equal((await transfer(s.player, s, { kind: 'coins', direction: 'toCharacter', characterId: s.kaelen.id, coins: { gp: 20 } })).status, 200);

  // The form opened with 0 gp; the owner edited to 5 gp while a transfer of 20 gp landed.
  const edited = await send(s.player, `${s.root}/characters/${s.kaelen.id}`, 'PATCH', { ...sheet('Kaelen'), coinsDelta: { gp: 5 } });
  assert.equal(edited.status, 200, await edited.clone().text());
  assert.equal((await body<CharacterResponse>(edited)).character.coins.gp, 25);

  const insufficient = await send(s.player, `${s.root}/characters/${s.kaelen.id}`, 'PATCH', { ...sheet('Kaelen'), coinsDelta: { gp: -26 } });
  assert.equal(insufficient.status, 422);
  const overflow = await send(s.player, `${s.root}/characters/${s.kaelen.id}`, 'PATCH', { ...sheet('Kaelen'), coinsDelta: { gp: 999_999 } });
  assert.equal(overflow.status, 422);
  const both = await send(s.player, `${s.root}/characters/${s.kaelen.id}`, 'PATCH', {
    ...sheet('Kaelen'), coins: { cp: 0, sp: 0, ep: 0, gp: 1, pp: 0 }, coinsDelta: { gp: 1 },
  });
  assert.equal(both.status, 422);
  const created = await send(s.player, `${s.root}/characters`, 'POST', { ...sheet('Novo'), coinsDelta: { gp: 1 } });
  assert.equal(created.status, 422);
  const after = (await body<CharacterResponse>(await s.player(`${s.root}/characters/${s.kaelen.id}`))).character;
  assert.equal(after.coins.gp, 25);
});

function next(socket: WebSocket, type: SocketMessage['type']): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${type}`)), 2000);
    const onMessage = (data: WebSocket.RawData) => {
      const raw = data.toString();
      if ((JSON.parse(raw) as SocketMessage).type !== type) return;
      clearTimeout(timer);
      socket.off('message', onMessage);
      resolve(raw);
    };
    socket.on('message', onMessage);
  });
}

test('every member socket is told the inventory changed, with no item or coin data', async () => {
  const server = await createTestServer(PROFILES);
  const sockets: WebSocket[] = [];
  try {
    const s = await setup(server);
    for (const code of ['lia', 'rafael'] as const) {
      const socket = connect(server.port, s.campaign.id, await signIn(server, code));
      sockets.push(socket);
      await new Promise((resolve) => socket.once('open', resolve));
    }
    const created = sockets.map((socket) => next(socket, 'inventory.changed'));
    const item = await addItem(s.master, s, { name: 'Cálice de prata', quantity: 1, note: 'Segredo' });
    for (const raw of await Promise.all(created)) {
      assert.deepEqual(JSON.parse(raw), { type: 'inventory.changed' });
      assert.ok(!raw.includes('Cálice') && !raw.includes('Segredo'));
    }

    const arriving = sockets.map((socket) => next(socket, 'inventory.changed'));
    assert.equal((await transfer(s.player, s, { kind: 'item', itemId: item.id, quantity: 1, direction: 'toCharacter', characterId: s.kaelen.id })).status, 200);
    for (const raw of await Promise.all(arriving)) assert.deepEqual(JSON.parse(raw), { type: 'inventory.changed' });
  } finally {
    for (const socket of sockets) socket.terminate();
    await server.close();
  }
});

test('a removed member stops seeing the inventory', async () => {
  const s = await setup();
  const item = await addItem(s.master, s, { name: 'Corda', quantity: 1 });
  const members = await body<{ members: { id: string; name: string }[] }>(await s.master(`${s.root}/members`));
  const miraMember = members.members.find((member) => member.name === s.mira.ownerName)!;
  assert.equal((await send(s.master, `${s.root}/members/${miraMember.id}`, 'DELETE')).status, 204);
  assert.equal((await send(s.otherPlayer, `${s.root}/inventory/items/${item.id}`, 'PATCH', { quantity: 2 })).status, 404);
  assert.equal((await s.otherPlayer(`${s.root}/inventory`)).status, 404);
});

test('only the owner edits items on a character sheet, not even the master', async () => {
  const s = await setup();
  const item = await addItem(s.otherPlayer, s, { name: 'Adaga', quantity: 1, characterId: s.mira.id });
  assert.equal((await send(s.master, `${s.root}/inventory/items/${item.id}`, 'PATCH', { quantity: 2 })).status, 403);
  assert.equal((await send(s.player, `${s.root}/inventory/items/${item.id}`, 'PATCH', { quantity: 2 })).status, 403);
  assert.equal((await send(s.master, `${s.root}/inventory/items/${item.id}`, 'DELETE')).status, 403);
  assert.equal((await send(s.otherPlayer, `${s.root}/inventory/items/${item.id}`, 'PATCH', { quantity: 2, quantityFrom: 1 })).status, 200);
});
