import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { eq } from 'drizzle-orm';
import { users, worldEntries } from '@quest-fast/db';
import {
  WORLD_LIMITS,
  type AssetUploadResponse,
  type CreatedCampaign,
  type MembersResponse,
  type SocketMessage,
  type WorldEntryInput,
  type WorldEntryResponse,
  type WorldListResponse,
} from '@quest-fast/shared';
import { SESSION_COOKIE } from '../auth/session.ts';
import { asUser, body, createTestApp, createTestServer, signIn, testImageFile } from '../testing.ts';

const PROFILES = {
  lia: { discordId: '111', name: 'Lia Martins', avatarUrl: null },
  rafael: { discordId: '222', name: 'Rafael', avatarUrl: null },
  bruna: { discordId: '444', name: 'Bruna', avatarUrl: null },
  outsider: { discordId: '333', name: 'Ana Estranha', avatarUrl: null },
};

type Request = ReturnType<typeof asUser>;

const npc: WorldEntryInput = {
  type: 'npc',
  title: 'Mestre Gorvan',
  body: 'Ferreiro da vila.',
  gmNotes: 'É o cultista.',
  visibility: 'public',
  viewerIds: [],
  questStatus: null,
  sessionDate: null,
  imageAssetId: null,
};

async function join(owner: Request, others: Request[]) {
  const campaign = await body<CreatedCampaign>(await owner('/api/campaigns', { method: 'POST', body: JSON.stringify({ name: 'Ecos de Phandalin' }) }));
  for (const member of others) await member('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: campaign.inviteCode }) });
  return campaign;
}

async function setup() {
  const app = createTestApp(PROFILES);
  const master = asUser(app, await signIn(app, 'lia'));
  const player = asUser(app, await signIn(app, 'rafael'));
  const other = asUser(app, await signIn(app, 'bruna'));
  const outsider = asUser(app, await signIn(app, 'outsider'));
  const campaign = await join(master, [player, other]);
  const world = `/api/campaigns/${campaign.id}/world`;
  const { members } = await body<MembersResponse>(await master(`/api/campaigns/${campaign.id}/members`));
  const idOf = (name: string) => members.find((member) => member.name === name)!;
  const create = async (fields: Partial<WorldEntryInput> = {}) => {
    const response = await master(world, { method: 'POST', body: JSON.stringify({ ...npc, ...fields }) });
    assert.equal(response.status, 201, await response.clone().text());
    return (await body<WorldEntryResponse>(response)).entry;
  };
  return { app, master, player, other, outsider, campaign, world, create, rafael: idOf('Rafael'), bruna: idOf('Bruna'), lia: idOf('Lia Martins') };
}

const titles = async (as: Request, world: string) => (await body<WorldListResponse>(await as(world))).entries.map((entry) => entry.title);

test('a non-member gets 404 to read and write the world', async () => {
  const { outsider, world, create } = await setup();
  const entry = await create();
  assert.equal((await outsider(world)).status, 404);
  assert.equal((await outsider(`${world}/${entry.id}`)).status, 404);
  assert.equal((await outsider(world, { method: 'POST', body: JSON.stringify(npc) })).status, 404);
  assert.equal((await outsider(`${world}/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ title: 'x' }) })).status, 404);
  assert.equal((await outsider(`${world}/${entry.id}`, { method: 'DELETE' })).status, 404);
});

test('a player cannot create, edit or delete an entry', async () => {
  const { app, player, world, create } = await setup();
  const entry = await create();
  assert.equal((await player(world, { method: 'POST', body: JSON.stringify(npc) })).status, 403);
  assert.equal((await player(`${world}/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ title: 'Hackeado' }) })).status, 403);
  assert.equal((await player(`${world}/${entry.id}`, { method: 'DELETE' })).status, 403);
  assert.equal(app.db.select().from(worldEntries).all().length, 1);
  assert.equal(app.db.select().from(worldEntries).get()!.title, 'Mestre Gorvan');
});

test('a private entry is neither listed nor readable for a player', async () => {
  const { master, player, world, create } = await setup();
  await create({ title: 'Vila de Phandalin', type: 'location' });
  const secret = await create({ title: 'Covil do culto', type: 'location', visibility: 'private' });

  assert.deepEqual(await titles(player, world), ['Vila de Phandalin']);
  assert.deepEqual(await titles(master, world), ['Covil do culto', 'Vila de Phandalin']);
  const refused = await player(`${world}/${secret.id}`);
  assert.equal(refused.status, 404);
  assert.ok(!(await refused.text()).includes('Covil'));
});

test('an entry revealed to some players reaches only them, without the others', async () => {
  const { player, other, world, create, rafael } = await setup();
  const handout = await create({ title: 'Carta do tio', visibility: 'some', viewerIds: [rafael.userId] });

  assert.deepEqual(await titles(player, world), ['Carta do tio']);
  assert.deepEqual(await titles(other, world), []);
  assert.equal((await other(`${world}/${handout.id}`)).status, 404);
  const { entry } = await body<WorldEntryResponse>(await player(`${world}/${handout.id}`));
  assert.equal(entry.visibility, 'some');
  assert.equal(entry.master, null);
});

test('the master notes never reach a player, in the list or the entry', async () => {
  const { master, player, world, create } = await setup();
  const entry = await create();
  for (const path of [world, `${world}/${entry.id}`]) {
    const text = await (await player(path)).text();
    assert.ok(!text.includes('cultista'), path);
  }
  assert.ok(!(await (await master(world)).text()).includes('cultista'));
  const { entry: full } = await body<WorldEntryResponse>(await master(`${world}/${entry.id}`));
  assert.equal(full.master?.gmNotes, 'É o cultista.');
});

test('only players of the campaign can be viewers', async () => {
  const { app, master, world, lia } = await setup();
  const stranger = app.db.select().from(users).where(eq(users.name, 'Ana Estranha')).get()!;
  for (const viewerIds of [[lia.userId], [stranger.id], ['nobody']]) {
    const refused = await master(world, { method: 'POST', body: JSON.stringify({ ...npc, visibility: 'some', viewerIds }) });
    assert.equal(refused.status, 422);
    assert.ok((await body<{ error: string; fields: { viewerIds?: string } }>(refused)).fields.viewerIds);
  }
});

test('the image is an asset of the same campaign', async () => {
  const { master, campaign, world, create } = await setup();
  const form = new FormData();
  form.append('file', await testImageFile('png'));
  const { asset } = await body<AssetUploadResponse>(await master(`/api/campaigns/${campaign.id}/assets`, { method: 'POST', body: form }));
  const entry = await create({ imageAssetId: asset.id });
  assert.equal(entry.imageUrl, asset.url);
  assert.equal(entry.master?.imageAssetId, asset.id);

  const elsewhere = await join(master, []);
  const foreign = new FormData();
  foreign.append('file', await testImageFile('png'));
  const other = await body<AssetUploadResponse>(await master(`/api/campaigns/${elsewhere.id}/assets`, { method: 'POST', body: foreign }));
  assert.equal((await master(world, { method: 'POST', body: JSON.stringify({ ...npc, imageAssetId: other.asset.id }) })).status, 422);
});

test('invalid entries are refused with the field that failed', async () => {
  const { master, world } = await setup();
  for (const fields of [{ title: '' }, { type: 'quest' }, { type: 'journal', sessionDate: '2026-02-30' }, { type: 'dragon' }]) {
    const refused = await master(world, { method: 'POST', body: JSON.stringify({ ...npc, ...fields }) });
    assert.equal(refused.status, 422, JSON.stringify(fields));
    assert.ok((await body<{ error: string }>(refused)).error);
  }
  assert.equal((await master(world, { method: 'POST', body: 'não é json' })).status, 422);
});

test('the master edits an entry, keeping its type, and the change reaches the players', async () => {
  const { master, player, world, create, rafael } = await setup();
  const entry = await create({ visibility: 'private' });
  assert.deepEqual(await titles(player, world), []);

  const edited = await master(`${world}/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ title: 'Gorvan', visibility: 'some', viewerIds: [rafael.userId] }) });
  assert.equal(edited.status, 200);
  assert.deepEqual(await titles(player, world), ['Gorvan']);
  assert.equal((await master(`${world}/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ type: 'quest' }) })).status, 422);

  // Back to private: the list of viewers goes with it.
  await master(`${world}/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'private' }) });
  assert.equal((await player(`${world}/${entry.id}`)).status, 404);
  await master(`${world}/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'some' }) });
  assert.equal((await player(`${world}/${entry.id}`)).status, 404);
});

test('the master deletes an entry; an entry of another campaign is not found', async () => {
  const { master, world, create } = await setup();
  const entry = await create();
  const elsewhere = await join(master, []);
  assert.equal((await master(`/api/campaigns/${elsewhere.id}/world/${entry.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await master(`/api/campaigns/${elsewhere.id}/world/${entry.id}`)).status, 404);
  assert.equal((await master(`${world}/${entry.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await master(`${world}/${entry.id}`)).status, 404);
  assert.equal((await master(`${world}/${entry.id}`, { method: 'DELETE' })).status, 404);
});

test('quests by status, journals in chronological order', async () => {
  const { player, world, create } = await setup();
  await create({ type: 'journal', title: 'Sessão 2', sessionDate: '2026-11-20' });
  await create({ type: 'journal', title: 'Sessão 1', sessionDate: '2026-11-13' });
  await create({ type: 'quest', title: 'Achar o tio', questStatus: 'completed' });
  await create({ type: 'quest', title: 'Bater no culto', questStatus: 'active' });
  assert.deepEqual(await titles(player, world), ['Bater no culto', 'Achar o tio', 'Sessão 1', 'Sessão 2']);
});

test('a campaign keeps up to the entry limit', async () => {
  const { app, master, campaign, world } = await setup();
  const at = new Date();
  app.db
    .insert(worldEntries)
    .values(Array.from({ length: WORLD_LIMITS.entriesPerCampaign }, (_, i) => ({ id: `e${i}`, campaignId: campaign.id, type: 'npc' as const, title: `NPC ${i}`, createdAt: at, updatedAt: at })))
    .run();
  assert.equal((await master(world, { method: 'POST', body: JSON.stringify(npc) })).status, 409);
});

test('a player who leaves or is removed is no longer a viewer', async () => {
  const { master, player, other, campaign, world, create, rafael, bruna } = await setup();
  const handout = await create({ visibility: 'some', viewerIds: [rafael.userId, bruna.userId] });

  assert.equal((await player(`/api/campaigns/${campaign.id}/members/me`, { method: 'DELETE' })).status, 204);
  assert.equal((await master(`/api/campaigns/${campaign.id}/members/${bruna.id}`, { method: 'DELETE' })).status, 204);
  const { entry } = await body<WorldEntryResponse>(await master(`${world}/${handout.id}`));
  assert.deepEqual(entry.master?.viewerIds, []);

  // Coming back does not bring back what had been revealed.
  await player('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: campaign.inviteCode }) });
  assert.equal((await player(`${world}/${handout.id}`)).status, 404);
  assert.equal((await other(world)).status, 404);
});

function connect(port: number, campaignId: string, session: string) {
  return new WebSocket(`ws://127.0.0.1:${port}/api/campaigns/${campaignId}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${session}` } });
}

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

test('every member socket is told the world changed, with no content', async (t) => {
  const server = await createTestServer(PROFILES);
  const app = { app: server.app };
  const masterSession = await signIn(app, 'lia');
  const playerSession = await signIn(app, 'rafael');
  const master = asUser(app, masterSession);
  const player = asUser(app, playerSession);
  const campaign = await join(master, [player]);
  const sockets = [connect(server.port, campaign.id, masterSession), connect(server.port, campaign.id, playerSession)];
  t.after(async () => {
    for (const socket of sockets) socket.close();
    await server.close();
  });
  await Promise.all(sockets.map((socket) => new Promise((resolve) => socket.once('open', resolve))));

  const arriving = sockets.map((socket) => next(socket, 'world.changed'));
  await master(`/api/campaigns/${campaign.id}/world`, { method: 'POST', body: JSON.stringify({ ...npc, visibility: 'private' }) });
  for (const raw of await Promise.all(arriving)) assert.deepEqual(JSON.parse(raw), { type: 'world.changed' });
});
