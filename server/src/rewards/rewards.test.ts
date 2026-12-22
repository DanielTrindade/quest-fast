import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { groupItems } from '@quest-fast/db';
import type {
  CharacterResponse,
  CreatedCampaign,
  FeedResponse,
  InventoryResponse,
  RewardDistributionResponse,
  SessionEvent,
  SocketMessage,
} from '@quest-fast/shared';
import { body, createTestServer, signIn } from '../testing.ts';
import { PROFILES, connect, send, setup, sheet, type Request, type Setup } from '../combat/test-setup.ts';

const requestId = () => randomUUID();

const distribute = (request: Request, s: Setup, payload: Record<string, unknown>) =>
  send(request, `${s.root}/rewards`, 'POST', payload);

const characterOf = async (request: Request, s: Setup, id: string) =>
  (await body<CharacterResponse>(await request(`${s.root}/characters/${id}`))).character;

const inventoryOf = async (request: Request, s: Setup) =>
  (await body<InventoryResponse>(await request(`${s.root}/inventory`))).inventory;

const feedOf = async (request: Request, s: Setup) =>
  (await body<FeedResponse>(await request(`${s.root}/feed`))).events;

const saveSheet = (request: Request, s: Setup, id: string, name: string, patch: Record<string, unknown>) =>
  send(request, `${s.root}/characters/${id}`, 'PATCH', { ...sheet(name), ...patch });

test('only the master distributes rewards; a player gets 403 and a non-member 404', async () => {
  const s = await setup();
  const payload = {
    requestId: requestId(),
    characterIds: [s.kaelen.id],
    reward: { kind: 'xp', xp: 300 },
  };

  assert.equal((await distribute(s.player, s, payload)).status, 403);
  assert.equal((await distribute(s.otherPlayer, s, payload)).status, 403);
  assert.equal((await distribute(s.outsider, s, { ...payload, requestId: requestId() })).status, 404);
  assert.equal((await s.app.app.request(`${s.root}/rewards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })).status, 401);

  assert.equal((await distribute(s.master, s, payload)).status, 201);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 300);
});

test('the master credits XP to another player sheet, but PATCH of that sheet stays owner-only', async () => {
  const s = await setup();
  await saveSheet(s.player, s, s.kaelen.id, 'Kaelen', { experience: 1500 });
  const created = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id, s.mira.id],
    reward: { kind: 'xp', xp: 300 },
  });
  assert.equal(created.status, 201, await created.clone().text());
  const answer = await body<RewardDistributionResponse>(created);
  assert.deepEqual(answer.distribution.characters.map((entry) => entry.name), ['Kaelen', 'Mira']);
  assert.deepEqual(answer.distribution.reward, { kind: 'xp', xp: 300 });

  const kaelen = await characterOf(s.player, s, s.kaelen.id);
  const mira = await characterOf(s.otherPlayer, s, s.mira.id);
  assert.equal(kaelen.experience, 1800);
  assert.equal(mira.experience, 300);
  assert.equal(kaelen.level, 3, 'XP never changes the level on its own');
  assert.equal(mira.level, 3);

  assert.equal((await saveSheet(s.master, s, s.kaelen.id, 'Kaelen', { equipment: 'Machado' })).status, 403);

  const edited = await saveSheet(s.player, s, s.kaelen.id, 'Kaelen', { level: 4 });
  assert.equal(edited.status, 200, await edited.clone().text());
  const afterEdit = await characterOf(s.player, s, s.kaelen.id);
  assert.equal(afterEdit.level, 4);
  assert.equal(afterEdit.experience, 1800, 'a stale form without XP keeps the reward');
});

test('a milestone increments the pending counter and never becomes XP; raising the level consumes it', async () => {
  const s = await setup();
  const first = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id],
    reward: { kind: 'milestone', milestone: 'Derrotaram o dragão' },
  });
  assert.equal(first.status, 201, await first.clone().text());
  const second = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id],
    reward: { kind: 'milestone', milestone: 'Salvaram a vila' },
  });
  assert.equal(second.status, 201);

  let kaelen = await characterOf(s.player, s, s.kaelen.id);
  assert.equal(kaelen.pendingMilestones, 2);
  assert.equal(kaelen.experience, 0);
  assert.equal(kaelen.level, 3);

  let edited = await saveSheet(s.player, s, s.kaelen.id, 'Kaelen', { level: 4 });
  assert.equal(edited.status, 200, await edited.clone().text());
  kaelen = await characterOf(s.player, s, s.kaelen.id);
  assert.equal(kaelen.level, 4);
  assert.equal(kaelen.pendingMilestones, 1);

  edited = await saveSheet(s.player, s, s.kaelen.id, 'Kaelen', { level: 4 });
  assert.equal(edited.status, 200);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).pendingMilestones, 1, 'same level consumes nothing');

  edited = await saveSheet(s.player, s, s.kaelen.id, 'Kaelen', { level: 5 });
  assert.equal(edited.status, 200);
  kaelen = await characterOf(s.player, s, s.kaelen.id);
  assert.equal(kaelen.level, 5);
  assert.equal(kaelen.pendingMilestones, 0);
});

test('coins are new treasure split by denomination, with the remainder going to the chest', async () => {
  const s = await setup();
  await saveSheet(s.player, s, s.kaelen.id, 'Kaelen', { coins: { cp: 1, sp: 0, ep: 0, gp: 5, pp: 0 } });
  await send(s.master, `${s.root}/inventory/coins`, 'POST', { delta: { gp: 10, sp: 4 } });

  const response = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id, s.mira.id],
    coins: { gp: 101, sp: 5, cp: 2 },
  });
  assert.equal(response.status, 201, await response.clone().text());
  const answer = await body<RewardDistributionResponse>(response);
  assert.deepEqual(answer.distribution.coins, {
    total: { cp: 2, sp: 5, ep: 0, gp: 101, pp: 0 },
    share: { cp: 1, sp: 2, ep: 0, gp: 50, pp: 0 },
    remainder: { cp: 0, sp: 1, ep: 0, gp: 1, pp: 0 },
  });

  const kaelen = await characterOf(s.player, s, s.kaelen.id);
  const mira = await characterOf(s.otherPlayer, s, s.mira.id);
  assert.deepEqual(kaelen.coins, { cp: 2, sp: 2, ep: 0, gp: 55, pp: 0 });
  assert.deepEqual(mira.coins, { cp: 1, sp: 2, ep: 0, gp: 50, pp: 0 });
  const chest = (await inventoryOf(s.master, s)).coins;
  assert.deepEqual(chest, { cp: 0, sp: 5, ep: 0, gp: 11, pp: 0 });
});

test('items are created on the selected sheets and the group can read them', async () => {
  const s = await setup();
  const response = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id, s.mira.id],
    items: [
      { name: '  Poção de cura ', quantity: 2, note: ' Vermelha ', characterId: s.kaelen.id },
      { name: 'Escudo', quantity: 1, characterId: s.mira.id },
    ],
  });
  assert.equal(response.status, 201, await response.clone().text());
  const answer = await body<RewardDistributionResponse>(response);
  assert.deepEqual(answer.distribution.items, [
    { name: 'Poção de cura', quantity: 2, note: 'Vermelha', characterId: s.kaelen.id, characterName: 'Kaelen' },
    { name: 'Escudo', quantity: 1, note: '', characterId: s.mira.id, characterName: 'Mira' },
  ]);
  const inventory = await inventoryOf(s.player, s);
  assert.deepEqual(
    inventory.items.map((item) => [item.name, item.quantity, item.note, item.characterId]).sort(),
    [
      ['Escudo', 1, '', s.mira.id],
      ['Poção de cura', 2, 'Vermelha', s.kaelen.id],
    ].sort(),
  );
});

test('the reward event reaches the feed of the whole table and the live socket', async () => {
  const s = await setup();
  await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id],
    reward: { kind: 'xp', xp: 450 },
    coins: { gp: 2 },
    items: [{ name: 'Corda', quantity: 1, characterId: s.kaelen.id }],
  });
  for (const request of [s.master, s.player, s.otherPlayer]) {
    const events = await feedOf(request, s);
    const rewardEvents = events.filter((event) => event.type === 'reward.distributed');
    assert.equal(rewardEvents.length, 1);
    const event = rewardEvents[0] as Extract<SessionEvent, { type: 'reward.distributed' }>;
    assert.equal(event.secret, false);
    assert.equal(event.userName, 'Lia Martins');
    assert.deepEqual(event.payload.characters, [{ id: s.kaelen.id, name: 'Kaelen' }]);
    assert.deepEqual(event.payload.reward, { kind: 'xp', xp: 450 });
    assert.deepEqual(event.payload.items, [{ name: 'Corda', quantity: 1, note: '', characterId: s.kaelen.id, characterName: 'Kaelen' }]);
  }

  const server = await createTestServer(PROFILES);
  let socket: ReturnType<typeof connect> | undefined;
  try {
    const live = await setup(server);
    socket = connect(server.port, live.campaign.id, await signIn(server, 'rafael'));
    await new Promise<void>((resolve, reject) => {
      socket!.once('open', () => resolve());
      socket!.once('error', reject);
    });
    const received = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for the reward event')), 2000);
      socket!.on('message', (data) => {
        const message = JSON.parse(data.toString()) as SocketMessage;
        if (message.type !== 'session.event' || message.event.type !== 'reward.distributed') return;
        clearTimeout(timer);
        resolve(data.toString());
      });
    });
    await send(live.master, `${live.root}/rewards`, 'POST', {
      requestId: requestId(),
      characterIds: [live.kaelen.id],
      reward: { kind: 'milestone', milestone: 'Sessão concluída' },
    });
    const raw = await received;
    assert.match(raw, /reward\.distributed/);
    assert.match(raw, /Sessão concluída/);
  } finally {
    socket?.terminate();
    await server.close();
  }
});

test('a recipient from another campaign answers 404 and changes nothing', async () => {
  const s = await setup();
  const elsewhere = await body<CreatedCampaign>(await send(s.master, '/api/campaigns', 'POST', { name: 'Outra mesa' }));
  await send(s.player, '/api/campaigns/join', 'POST', { code: elsewhere.inviteCode });
  const foreign = (await body<CharacterResponse>(
    await send(s.player, `/api/campaigns/${elsewhere.id}/characters`, 'POST', sheet('Forasteiro')),
  )).character;

  const response = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id, foreign.id],
    reward: { kind: 'xp', xp: 300 },
    coins: { gp: 10 },
  });
  assert.equal(response.status, 404);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 0);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).coins.gp, 0);
  assert.deepEqual((await inventoryOf(s.master, s)).coins, { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
  assert.equal((await feedOf(s.master, s)).filter((event) => event.type === 'reward.distributed').length, 0);
});

test('a character at the XP cap does not hold back the others', async () => {
  const s = await setup();
  await saveSheet(s.otherPlayer, s, s.mira.id, 'Mira', { experience: 355000 });
  const response = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id, s.mira.id],
    reward: { kind: 'xp', xp: 2000 },
  });
  assert.equal(response.status, 201);
  const { distribution, event } = await body<RewardDistributionResponse>(response);
  assert.deepEqual(distribution.xpCapped, [{ id: s.mira.id, name: 'Mira' }]);
  assert.deepEqual(event.payload.xpCapped, distribution.xpCapped);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 2000);
  assert.equal((await characterOf(s.otherPlayer, s, s.mira.id)).experience, 355000);

  await saveSheet(s.otherPlayer, s, s.mira.id, 'Mira', { experience: 354000 });
  assert.equal((await distribute(s.master, s, {
    requestId: requestId(), characterIds: [s.mira.id], reward: { kind: 'xp', xp: 2000 },
  })).status, 201);
  assert.equal((await characterOf(s.otherPlayer, s, s.mira.id)).experience, 355000);
});

test('a partial failure rolls back XP, coins, items, feed and the idempotency record', async () => {
  const s = await setup();
  await saveSheet(s.player, s, s.kaelen.id, 'Kaelen', { coins: { cp: 0, sp: 0, ep: 0, gp: 1, pp: 0 } });
  await saveSheet(s.otherPlayer, s, s.mira.id, 'Mira', { coins: { cp: 0, sp: 0, ep: 0, gp: 999_999, pp: 0 } });
  const id = requestId();
  const payload = {
    requestId: id,
    characterIds: [s.kaelen.id, s.mira.id],
    reward: { kind: 'xp', xp: 2000 },
    coins: { gp: 10 },
    items: [{ name: 'Anel', quantity: 1, characterId: s.kaelen.id }],
  };
  const refused = await distribute(s.master, s, payload);
  assert.equal(refused.status, 409);
  assert.match((await body<{ error: string }>(refused)).error, /Mira/);

  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 0);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).coins.gp, 1);
  assert.equal((await characterOf(s.otherPlayer, s, s.mira.id)).experience, 0);
  assert.deepEqual((await inventoryOf(s.master, s)).coins, { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
  assert.deepEqual((await inventoryOf(s.master, s)).items, []);
  assert.equal((await feedOf(s.master, s)).filter((event) => event.type === 'reward.distributed').length, 0);

  await saveSheet(s.otherPlayer, s, s.mira.id, 'Mira', { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });
  assert.equal((await distribute(s.master, s, payload)).status, 201, 'failed request left no idempotency row');
});

test('a coin overflow on one recipient rolls back every sheet, the chest and the feed', async () => {
  const s = await setup();
  await saveSheet(s.otherPlayer, s, s.mira.id, 'Mira', { coins: { cp: 0, sp: 0, ep: 0, gp: 999_999, pp: 0 } });
  const response = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id, s.mira.id],
    reward: { kind: 'xp', xp: 100 },
    coins: { gp: 20, sp: 3 },
  });
  assert.equal(response.status, 409);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 0);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).coins.gp, 0);
  assert.equal((await characterOf(s.otherPlayer, s, s.mira.id)).experience, 0);
  const chest = (await inventoryOf(s.master, s)).coins;
  assert.deepEqual(chest, { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
  assert.equal((await feedOf(s.master, s)).filter((event) => event.type === 'reward.distributed').length, 0);
});

test('the item limit also rolls back the whole distribution before writing anything', async () => {
  const s = await setup();
  const at = new Date();
  s.app.db
    .insert(groupItems)
    .values(Array.from({ length: 499 }, (_, i) => ({
      id: `bulk-${i}`,
      campaignId: s.campaign.id,
      name: `Item ${i}`,
      quantity: 1,
      createdAt: at,
      updatedAt: at,
    })))
    .run();
  const response = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id],
    reward: { kind: 'xp', xp: 100 },
    items: [
      { name: 'Anel', quantity: 1, characterId: s.kaelen.id },
      { name: 'Colar', quantity: 1, characterId: s.kaelen.id },
    ],
  });
  assert.equal(response.status, 409);
  assert.match((await body<{ error: string }>(response)).error, /limite/);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 0);
  assert.equal((await inventoryOf(s.master, s)).items.length, 499);
  assert.equal((await feedOf(s.master, s)).filter((event) => event.type === 'reward.distributed').length, 0);
});

test('a resend with the same request id applies nothing twice; a different body is 409', async () => {
  const s = await setup();
  const id = requestId();
  const payload = {
    requestId: id,
    characterIds: [s.kaelen.id],
    reward: { kind: 'xp', xp: 300 } as const,
    coins: { gp: 7 } as const,
    items: [{ name: 'Corda', quantity: 1, characterId: s.kaelen.id }],
  };
  const first = await distribute(s.master, s, payload);
  assert.equal(first.status, 201);
  const firstBody = await body<RewardDistributionResponse>(first);

  const replay = await distribute(s.master, s, payload);
  assert.equal(replay.status, 200);
  const replayBody = await body<RewardDistributionResponse>(replay);
  assert.deepEqual(replayBody, firstBody);

  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 300);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).coins.gp, 7);
  assert.equal((await inventoryOf(s.master, s)).coins.gp, 0);
  assert.equal((await inventoryOf(s.master, s)).items.length, 1);
  assert.equal((await feedOf(s.master, s)).filter((event) => event.type === 'reward.distributed').length, 1);

  const changed = await distribute(s.master, s, { ...payload, reward: { kind: 'xp', xp: 301 } });
  assert.equal(changed.status, 409);
  assert.match((await body<{ error: string }>(changed)).error, /outros dados/);
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 300);
  assert.equal((await feedOf(s.master, s)).filter((event) => event.type === 'reward.distributed').length, 1);

  const concurrentId = requestId();
  const concurrentPayload = {
    requestId: concurrentId,
    characterIds: [s.mira.id],
    reward: { kind: 'xp', xp: 50 },
  };
  const [a, b] = await Promise.all([
    distribute(s.master, s, concurrentPayload),
    distribute(s.master, s, concurrentPayload),
  ]);
  assert.deepEqual([a.status, b.status].sort((x, y) => x - y), [200, 201]);
  assert.equal((await characterOf(s.otherPlayer, s, s.mira.id)).experience, 50);
  assert.equal((await feedOf(s.master, s)).filter((event) => event.type === 'reward.distributed').length, 2);
});

test('malformed distributions are rejected with 422 and change nothing', async () => {
  const s = await setup();
  const base = {
    requestId: requestId(),
    characterIds: [s.kaelen.id],
    reward: { kind: 'xp', xp: 100 },
  };
  for (const payload of [
    { ...base, requestId: 'bad' },
    { ...base, characterIds: [] },
    { ...base, characterIds: [s.kaelen.id, s.kaelen.id] },
    { requestId: requestId(), characterIds: [s.kaelen.id] },
    { ...base, reward: { kind: 'xp', xp: 0 } },
    { ...base, reward: { kind: 'milestone', milestone: '   ' } },
    { ...base, coins: { gp: -1 } },
    { ...base, items: [{ name: 'Corda', quantity: 1, characterId: s.mira.id }] },
  ]) {
    const response = await distribute(s.master, s, payload);
    assert.equal(response.status, 422, JSON.stringify(payload));
    assert.ok((await body<{ error: string }>(response)).error);
  }
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 0);
});

test('an archived campaign refuses rewards with 409 and keeps its sheets untouched', async () => {
  const s = await setup();
  assert.equal((await send(s.master, `${s.root}/archive`, 'POST')).status, 200);
  const response = await distribute(s.master, s, {
    requestId: requestId(),
    characterIds: [s.kaelen.id],
    reward: { kind: 'xp', xp: 300 },
    coins: { gp: 10 },
    items: [{ name: 'Corda', quantity: 1, characterId: s.kaelen.id }],
  });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: 'Esta mesa está arquivada.' });
  assert.equal((await characterOf(s.player, s, s.kaelen.id)).experience, 0);
  assert.deepEqual((await inventoryOf(s.player, s)).coins, { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
  assert.deepEqual((await inventoryOf(s.player, s)).items, []);
  assert.equal((await feedOf(s.player, s)).filter((event) => event.type === 'reward.distributed').length, 0);
});
