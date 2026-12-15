import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import {
  assets,
  campaignMembers,
  campaigns,
  characters,
  combatants,
  encounters,
  scenes,
  sessionEvents,
  tokens,
  users,
} from '@quest-fast/db';
import type {
  CampaignDetail,
  CampaignsResponse,
  CharacterListResponse,
  CharacterSheet,
  CreatedCampaign,
  EncounterResponse,
  MyCharacterListResponse,
  OnboardingResponse,
  SceneResponse,
  SceneView,
  TrainingStatus,
} from '@quest-fast/shared';
import { generateInviteCode, NOT_A_MEMBER_CLOSE_CODE } from '@quest-fast/shared';
import { SESSION_COOKIE } from '../auth/session.ts';
import { asUser, body, createTestApp, createTestServer, signIn, testEnv, testImageFile } from '../testing.ts';
import { advance, connect, send } from '../combat/test-setup.ts';
import { cleanupExpiredTraining, TRAINING_MAP_PATH } from './service.ts';

const PROFILES = {
  ana: { discordId: '111', name: 'Ana Souza', avatarUrl: null },
  caio: { discordId: '222', name: 'Caio Lima', avatarUrl: null },
  bruna: { discordId: '333', name: 'Bruna Reis', avatarUrl: null },
};

type Request = ReturnType<typeof asUser>;

async function setup(role: 'master' | 'player' | 'both' = 'master') {
  const a = createTestApp(PROFILES);
  const ana = asUser(a, await signIn(a, 'ana'));
  const caio = asUser(a, await signIn(a, 'caio'));
  const bruna = asUser(a, await signIn(a, 'bruna'));
  await ana('/api/me/onboarding', {
    method: 'PATCH',
    body: JSON.stringify({ role, tourCompleted: true }),
  });
  return { a, ana, caio, bruna };
}

function postTraining(request: Request) {
  return request('/api/me/training', { method: 'POST' });
}

function trainingStatus(request: Request) {
  return request('/api/me/training');
}

async function start(request: Request) {
  const response = await postTraining(request);
  assert.ok(response.status === 200 || response.status === 201, await response.clone().text());
  return body<TrainingStatus>(response);
}

async function seedOf(request: Request, campaignId: string) {
  const root = `/api/campaigns/${campaignId}`;
  const detail = await body<CampaignDetail>(await request(root));
  const { characters: roster } = await body<CharacterListResponse>(await request(`${root}/characters`));
  const character = roster[0]!;
  const sheet = (await body<{ character: CharacterSheet }>(await request(`${root}/characters/${character.id}`))).character;
  const { encounters: list } = await body<{ encounters: { id: string; status: string }[] }>(await request(`${root}/encounters`));
  const encounter = (await body<EncounterResponse>(await request(`${root}/encounters/${list[0]!.id}`))).encounter;
  const scene = (await body<SceneResponse>(await request(`${root}/scenes/active`))).scene;
  const characterCombatant = encounter.combatants.find((combatant) => combatant.characterId === character.id)!;
  const monster = encounter.combatants.find((combatant) => combatant.source !== 'character')!;
  const characterToken = scene.tokens.find((token) => token.characterId === character.id)!;
  return { root, detail, character, sheet, encounter, scene, characterCombatant, monster, characterToken };
}

async function rollSheet(request: Request, campaignId: string, characterId: string) {
  return request(`/api/campaigns/${campaignId}/characters/${characterId}/rolls`, {
    method: 'POST',
    body: JSON.stringify({ kind: 'check', ability: 'strength', mode: 'normal' }),
  });
}

async function moveCharacterToken(request: Request, campaignId: string, scene: SceneView, token: { id: string; x: number; y: number }) {
  return request(`/api/campaigns/${campaignId}/scenes/${scene.id}/tokens/${token.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ x: token.x + 50, y: token.y }),
  });
}

async function attackWithRoll(request: Request, campaignId: string, encounterId: string, combatantId: string, targetId: string, random: number) {
  const original = Math.random;
  Math.random = () => random;
  try {
    return await request(`/api/campaigns/${campaignId}/encounters/${encounterId}/combatants/${combatantId}/attack`, {
      method: 'POST',
      body: JSON.stringify({ attackIndex: 0, targetIds: [targetId], mode: 'normal' }),
    });
  } finally {
    Math.random = original;
  }
}

async function applyPendingDamage(request: Request, campaignId: string, encounterId: string, monsterId: string) {
  const encounter = (await body<EncounterResponse>(
    await request(`/api/campaigns/${campaignId}/encounters/${encounterId}`),
  )).encounter;
  const monster = encounter.combatants.find((combatant) => combatant.id === monsterId)!;
  const reminder = monster.reminders.find((item) => item.kind === 'pendingDamage')!;
  return request(`/api/campaigns/${campaignId}/encounters/${encounterId}/combatants/${monsterId}/reminders/${reminder.id}/apply`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

async function finishMasterTraining(request: Request, campaignId: string) {
  const seed = await seedOf(request, campaignId);
  assert.equal((await rollSheet(request, campaignId, seed.character.id)).status, 201);
  assert.equal((await moveCharacterToken(request, campaignId, seed.scene, seed.characterToken)).status, 200);
  assert.equal(
    (await attackWithRoll(request, campaignId, seed.encounter.id, seed.characterCombatant.id, seed.monster.id, 0.5)).status,
    200,
  );
  assert.equal((await applyPendingDamage(request, campaignId, seed.encounter.id, seed.monster.id)).status, 200);
  assert.equal(
    (await advance(request, `${seed.root}/encounters/${seed.encounter.id}`, seed.characterCombatant.id, 1)).status,
    200,
  );
  return seed;
}

test('the training routes require a session', async () => {
  const a = createTestApp(PROFILES);
  assert.equal((await a.app.request('/api/me/training')).status, 401);
  assert.equal((await a.app.request('/api/me/training', { method: 'POST' })).status, 401);
  assert.equal((await a.app.request('/api/me/training', { method: 'DELETE' })).status, 401);
});

test('creating the training table seeds it and keeps it out of the account lists and facts', async () => {
  const { a, ana, caio } = await setup('master');
  const created = await start(ana);
  assert.equal(created.completed, false);
  assert.ok(created.campaignId);
  assert.deepEqual(created.steps, [
    { id: 'roll', done: false },
    { id: 'attack', done: false },
    { id: 'move', done: false },
    { id: 'damage', done: false },
    { id: 'turn', done: false },
  ]);
  const campaignId = created.campaignId;

  const seed = await seedOf(ana, campaignId);
  assert.equal(seed.detail.training, true);
  assert.equal(seed.detail.inviteCode, undefined);
  assert.equal(seed.scene.mapUrl, '/training/table-map.jpg');
  assert.equal(seed.scene.tokens.length, 2);
  assert.equal(seed.encounter.status, 'active');
  assert.equal(seed.encounter.round, 1);
  assert.equal(seed.sheet.active, true);
  assert.equal(seed.monster.hpCurrent, 12);

  const stored = a.db.select().from(campaigns).where(eq(campaigns.id, campaignId)).get()!;
  assert.equal(stored.trainingUserId, (await body<{ user: { id: string } }>(await ana('/api/auth/me'))).user.id);
  assert.equal(a.db.select().from(assets).where(eq(assets.campaignId, campaignId)).get()!.path, TRAINING_MAP_PATH);

  const listed = await body<CampaignsResponse>(await ana('/api/campaigns'));
  assert.equal(listed.campaigns.some((campaign) => campaign.id === campaignId), false);
  const gallery = await body<MyCharacterListResponse>(await ana('/api/me/characters'));
  assert.equal(gallery.characters.length, 0);

  const onboarding = await body<OnboardingResponse>(await ana('/api/me/onboarding'));
  assert.equal(onboarding.playerCampaignId, null);
  assert.equal(onboarding.masterCampaignId, null);
  assert.equal(onboarding.onboarding.trainingCompletedAt, null);
  assert.deepEqual(onboarding.steps.filter((step) => step.done).map((step) => step.id), ['sign-in']);
  assert.deepEqual(onboarding.steps.at(-1), { id: 'train', done: false, optional: true });

  const outsider = await caio(`/api/campaigns/${campaignId}`);
  assert.equal(outsider.status, 404);
  for (const path of ['characters', 'feed', 'chat', 'scenes/active', 'encounters', 'statblocks', 'world']) {
    assert.equal((await caio(`/api/campaigns/${campaignId}/${path}`)).status, 404, path);
  }

  const inviteCode = stored.inviteCode;
  assert.equal((await a.app.request(`/api/invites/${inviteCode}`)).status, 404);
  assert.equal((await a.app.request(`/api/invites/${inviteCode}/card.png`)).status, 404);
  assert.equal((await caio('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: inviteCode }) })).status, 404);
  assert.equal((await ana(`/api/campaigns/${campaignId}/invite`, { method: 'POST' })).status, 409);
  assert.equal((await caio(`/api/campaigns/${campaignId}/invite`, { method: 'POST' })).status, 404);
});

test('the training character and rolls do not count as onboarding facts', async () => {
  const { ana } = await setup('both');
  const created = await start(ana);
  assert.ok(created.campaignId);
  const seed = await seedOf(ana, created.campaignId);
  assert.equal((await rollSheet(ana, created.campaignId, seed.character.id)).status, 201);
  const state = await body<OnboardingResponse>(await ana('/api/me/onboarding'));
  assert.equal(state.playerCampaignId, null);
  assert.equal(state.masterCampaignId, null);
  assert.deepEqual(state.steps.filter((step) => step.done).map((step) => step.id), ['sign-in']);
  for (const id of ['character', 'roll', 'create-campaign', 'invite', 'train'] as const) {
    assert.equal(state.steps.find((step) => step.id === id)?.done, false, id);
  }
});

test('the training invite page falls back to the generic tags', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qf-training-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><title>quest-fast</title></head><body><div id="root"></div></body></html>');
  const a = createTestApp(PROFILES, { env: { ...testEnv, clientDir: dir }, serveClient: true });
  const ana = asUser(a, await signIn(a, 'ana'));
  const created = await start(ana);
  const stored = a.db.select().from(campaigns).where(eq(campaigns.id, created.campaignId!)).get()!;
  const response = await a.app.request(`/invite/${stored.inviteCode}`);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title>Quest Fast<\/title>/);
  assert.ok(!html.includes('Mesa de treino'));
  assert.ok(!html.includes('og:image'));
});

test('another user cannot open the training table socket', async () => {
  const server = await createTestServer(PROFILES);
  try {
    const anaSession = await signIn(server, 'ana');
    const ana = asUser(server, anaSession);
    await ana('/api/me/onboarding', { method: 'PATCH', body: JSON.stringify({ role: 'master' }) });
    const created = await start(ana);
    assert.ok(created.campaignId);
    const caioSession = await signIn(server, 'caio');
    const outsider = new WebSocket(`ws://127.0.0.1:${server.port}/api/campaigns/${created.campaignId}/ws`, {
      headers: { cookie: `${SESSION_COOKIE}=${caioSession}` },
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('outsider socket stayed open')), 2000);
      outsider.on('close', () => { clearTimeout(timer); resolve(); });
      outsider.on('error', () => {});
    });
    const member = connect(server.port, created.campaignId, anaSession);
    await new Promise<void>((resolve, reject) => {
      member.once('open', () => resolve());
      member.once('error', reject);
    });
    member.close();
  } finally {
    await server.close();
  }
});

test('asking again resumes the existing table and the database keeps one per account', async () => {
  const { a, ana } = await setup('master');
  const [first, second] = await Promise.all([postTraining(ana), postTraining(ana)]);
  assert.ok([first.status, second.status].includes(201));
  const firstBody = await body<TrainingStatus>(first);
  const secondBody = await body<TrainingStatus>(second);
  assert.ok(firstBody.campaignId);
  assert.equal(firstBody.campaignId, secondBody.campaignId);
  assert.equal(
    a.db.select().from(campaigns).where(eq(campaigns.trainingUserId, (await body<{ user: { id: string } }>(await ana('/api/auth/me'))).user.id)).all().length,
    1,
  );

  const resumed = await postTraining(ana);
  assert.equal(resumed.status, 200);
  assert.equal((await body<TrainingStatus>(resumed)).campaignId, firstBody.campaignId);

  const user = a.db.select().from(users).where(eq(users.discordId, '111')).get()!;
  let uniqueError = '';
  try {
    a.db.insert(campaigns).values({
      id: 'duplicate-training',
      name: 'Outra',
      description: '',
      inviteCode: generateInviteCode(),
      trainingUserId: user.id,
    }).run();
  } catch (error) {
    for (let current = error; current instanceof Error; current = current.cause) uniqueError += ` ${current.message}`;
  }
  assert.match(uniqueError, /UNIQUE/);
});

test('asset and map uploads are refused in the training table', async () => {
  const { a, ana } = await setup('master');
  const created = await start(ana);
  assert.ok(created.campaignId);
  const seed = await seedOf(ana, created.campaignId);
  const before = a.db.select().from(assets).where(eq(assets.campaignId, created.campaignId)).all().length;

  const assetForm = new FormData();
  assetForm.set('file', await testImageFile('png'));
  const assetResponse = await ana(`${seed.root}/assets`, { method: 'POST', body: assetForm });
  assert.equal(assetResponse.status, 409);
  assert.match((await body<{ error: string }>(assetResponse)).error, /treino/);

  const sceneForm = new FormData();
  sceneForm.set('name', 'Outro mapa');
  sceneForm.set('image', await testImageFile('png'));
  const sceneResponse = await ana(`${seed.root}/scenes`, { method: 'POST', body: sceneForm });
  assert.equal(sceneResponse.status, 409);
  assert.match((await body<{ error: string }>(sceneResponse)).error, /treino/);

  const mapForm = new FormData();
  mapForm.set('image', await testImageFile('png'));
  const mapResponse = await ana(`${seed.root}/scenes/${seed.scene.id}/map`, { method: 'PUT', body: mapForm });
  assert.equal(mapResponse.status, 409);
  assert.match((await body<{ error: string }>(mapResponse)).error, /treino/);

  const after = a.db.select().from(assets).where(eq(assets.campaignId, created.campaignId)).all().length;
  assert.equal(after, before);
});

test('two accounts share the static map path with one asset row each', async () => {
  const { a, ana, caio } = await setup('master');
  const anaTraining = await start(ana);
  const caioTraining = await start(caio);
  assert.notEqual(anaTraining.campaignId, caioTraining.campaignId);
  const rows = a.db.select().from(assets).all();
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.path), [TRAINING_MAP_PATH, TRAINING_MAP_PATH]);
  assert.equal((await body<SceneResponse>(await caio(`/api/campaigns/${caioTraining.campaignId}/scenes/active`))).scene.mapUrl, '/training/table-map.jpg');
});

test('the last step records completion in onboarding and the button deletes the table', async () => {
  const { a, ana, caio } = await setup('master');
  const created = await start(ana);
  assert.ok(created.campaignId);
  const campaignId = created.campaignId;
  const seed = await seedOf(ana, campaignId);

  assert.equal((await rollSheet(ana, campaignId, seed.character.id)).status, 201);
  let status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.deepEqual(status.steps.map((step) => step.done), [true, false, false, false, false]);

  assert.equal((await moveCharacterToken(ana, campaignId, seed.scene, seed.characterToken)).status, 200);
  status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.deepEqual(status.steps.map((step) => step.done), [true, false, true, false, false]);

  assert.equal(
    (await attackWithRoll(ana, campaignId, seed.encounter.id, seed.characterCombatant.id, seed.monster.id, 0)).status,
    200,
  );
  status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.deepEqual(status.steps.map((step) => step.done), [true, false, true, false, false]);
  assert.equal(status.completed, false);

  assert.equal((await advance(ana, `${seed.root}/encounters/${seed.encounter.id}`, seed.characterCombatant.id, 1)).status, 200);
  status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.deepEqual(status.steps.map((step) => step.done), [true, false, true, false, true]);

  assert.equal((await advance(ana, `${seed.root}/encounters/${seed.encounter.id}`, seed.monster.id, 1)).status, 200);
  assert.equal(
    (await attackWithRoll(ana, campaignId, seed.encounter.id, seed.characterCombatant.id, seed.monster.id, 0.5)).status,
    200,
  );
  status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.equal(status.completed, false);
  assert.deepEqual(status.steps.map((step) => step.done), [true, true, true, false, true]);

  assert.equal((await applyPendingDamage(ana, campaignId, seed.encounter.id, seed.monster.id)).status, 200);
  status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.equal(status.completed, true);
  assert.deepEqual(status.steps.map((step) => step.done), [true, true, true, true, true]);

  const onboarding = await body<OnboardingResponse>(await ana('/api/me/onboarding'));
  assert.ok(onboarding.onboarding.trainingCompletedAt);
  assert.deepEqual(onboarding.steps.at(-1), { id: 'train', done: true, optional: true });
  assert.equal(onboarding.playerCampaignId, null);
  assert.equal(onboarding.masterCampaignId, null);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, campaignId)).get() !== undefined, true);

  const deleted = await ana('/api/me/training', { method: 'DELETE' });
  assert.equal(deleted.status, 204);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, campaignId)).get(), undefined);
  assert.equal(a.db.select().from(scenes).where(eq(scenes.campaignId, campaignId)).all().length, 0);
  assert.equal(a.db.select().from(assets).where(eq(assets.campaignId, campaignId)).all().length, 0);
  assert.equal(a.db.select().from(characters).where(eq(characters.campaignId, campaignId)).all().length, 0);
  assert.equal(a.db.select().from(sessionEvents).where(eq(sessionEvents.campaignId, campaignId)).all().length, 0);
  assert.equal(a.db.select().from(encounters).where(eq(encounters.campaignId, campaignId)).all().length, 0);
  assert.equal(a.db.select().from(campaignMembers).where(eq(campaignMembers.campaignId, campaignId)).all().length, 0);
  assert.equal(a.db.select().from(combatants).where(eq(combatants.encounterId, seed.encounter.id)).all().length, 0);
  assert.equal(a.db.select().from(tokens).where(eq(tokens.sceneId, seed.scene.id)).all().length, 0);
  assert.equal((await body<OnboardingResponse>(await ana('/api/me/onboarding'))).onboarding.trainingCompletedAt !== null, true);
  assert.equal((await ana('/api/me/training', { method: 'DELETE' })).status, 204);
  assert.equal((await caio(`/api/campaigns/${campaignId}`)).status, 404);
});

test('a pure player finishes after rolling, attacking and moving', async () => {
  const { ana } = await setup('player');
  const created = await start(ana);
  assert.ok(created.campaignId);
  assert.deepEqual(created.steps.map((step) => step.id), ['roll', 'attack', 'move']);
  const seed = await seedOf(ana, created.campaignId);
  assert.equal((await rollSheet(ana, created.campaignId, seed.character.id)).status, 201);
  assert.equal((await moveCharacterToken(ana, created.campaignId, seed.scene, seed.characterToken)).status, 200);
  assert.equal(
    (await attackWithRoll(ana, created.campaignId, seed.encounter.id, seed.characterCombatant.id, seed.monster.id, 0.5)).status,
    200,
  );
  const status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.equal(status.completed, true);
  const onboarding = await body<OnboardingResponse>(await ana('/api/me/onboarding'));
  assert.ok(onboarding.onboarding.trainingCompletedAt);
  assert.equal(onboarding.steps.at(-1)?.done, true);
});

test('a miss does not complete the attack step and a retry does', async () => {
  const { ana } = await setup('master');
  const created = await start(ana);
  assert.ok(created.campaignId);
  const seed = await seedOf(ana, created.campaignId);
  const miss = await attackWithRoll(ana, created.campaignId, seed.encounter.id, seed.characterCombatant.id, seed.monster.id, 0);
  assert.equal(miss.status, 200);
  let status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.equal(status.steps.find((step) => step.id === 'attack')?.done, false);
  assert.equal((await advance(ana, `${seed.root}/encounters/${seed.encounter.id}`, seed.characterCombatant.id, 1)).status, 200);
  assert.equal((await advance(ana, `${seed.root}/encounters/${seed.encounter.id}`, seed.monster.id, 1)).status, 200);
  const retry = await attackWithRoll(ana, created.campaignId, seed.encounter.id, seed.characterCombatant.id, seed.monster.id, 0.5);
  assert.equal(retry.status, 200);
  status = await body<TrainingStatus>(await trainingStatus(ana));
  assert.equal(status.steps.find((step) => step.id === 'attack')?.done, true);
});

test('after completing, asking again creates another table and the trail step stays done', async () => {
  const { ana } = await setup('master');
  const created = await start(ana);
  assert.ok(created.campaignId);
  await finishMasterTraining(ana, created.campaignId);
  const completed = await body<TrainingStatus>(await trainingStatus(ana));
  assert.equal(completed.completed, true);

  const again = await postTraining(ana);
  assert.equal(again.status, 201);
  const next = await body<TrainingStatus>(again);
  assert.ok(next.campaignId);
  assert.notEqual(next.campaignId, created.campaignId);
  assert.equal(next.completed, false);
  assert.deepEqual(next.steps.map((step) => step.done), [false, false, false, false, false]);
  const onboarding = await body<OnboardingResponse>(await ana('/api/me/onboarding'));
  assert.ok(onboarding.onboarding.trainingCompletedAt);
  assert.equal(onboarding.steps.at(-1)?.done, true);
});

test('the sweep deletes inactive or completed training tables and never a real campaign', async () => {
  const { a, ana } = await setup('master');
  const real = await body<CreatedCampaign>(
    await send(ana, '/api/campaigns', 'POST', { name: 'Mesa real' }),
  );
  const created = await start(ana);
  assert.ok(created.campaignId);
  const seed = await seedOf(ana, created.campaignId);
  const sceneId = seed.scene.id;
  const tokenId = seed.characterToken.id;
  const userId = (await body<{ user: { id: string } }>(await ana('/api/auth/me'))).user.id;
  a.locks.grab({
    campaignId: created.campaignId,
    sceneId,
    tokenId,
    userId,
    userName: 'Ana Souza',
    role: 'master',
    mapWidth: seed.scene.mapWidth,
    mapHeight: seed.scene.mapHeight,
  });
  assert.ok(a.locks.holder(tokenId));
  let closedCode: number | undefined;
  const fakeSocket = {
    readyState: 1,
    OPEN: 1,
    on: () => {},
    send: () => {},
    close: (code?: number) => { closedCode = code; },
  };
  a.hub.join(created.campaignId, { role: 'master', userId }, fakeSocket as unknown as WebSocket);
  assert.equal(a.hub.connected(created.campaignId, userId), true);

  a.db.update(campaigns)
    .set({ lastActivityAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
    .where(eq(campaigns.id, created.campaignId))
    .run();

  const deleted = await cleanupExpiredTraining({ db: a.db, hub: a.hub, locks: a.locks });
  assert.equal(deleted, 1);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, created.campaignId)).get(), undefined);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, real.id)).get() !== undefined, true);
  assert.equal(a.db.select().from(scenes).where(eq(scenes.campaignId, created.campaignId)).all().length, 0);
  assert.equal(a.db.select().from(assets).where(eq(assets.campaignId, created.campaignId)).all().length, 0);
  assert.equal(a.db.select().from(characters).where(eq(characters.campaignId, created.campaignId)).all().length, 0);
  assert.equal(a.locks.holder(tokenId), undefined);
  assert.equal(closedCode, NOT_A_MEMBER_CLOSE_CODE);
  assert.equal(a.hub.connected(created.campaignId, userId), false);
  assert.equal((await ana(`/api/campaigns/${real.id}`)).status, 200);

  const completed = await start(ana);
  assert.ok(completed.campaignId);
  await finishMasterTraining(ana, completed.campaignId);
  const removedCompleted = await cleanupExpiredTraining({ db: a.db, hub: a.hub, locks: a.locks });
  assert.equal(removedCompleted, 1);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, completed.campaignId)).get(), undefined);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, real.id)).get() !== undefined, true);
});

test('ending training by button removes the table without marking the account completed', async () => {
  const { a, ana } = await setup('master');
  const created = await start(ana);
  assert.ok(created.campaignId);
  assert.equal((await ana('/api/me/training', { method: 'DELETE' })).status, 204);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, created.campaignId)).get(), undefined);
  const onboarding = await body<OnboardingResponse>(await ana('/api/me/onboarding'));
  assert.equal(onboarding.onboarding.trainingCompletedAt, null);
  assert.equal(onboarding.steps.at(-1)?.done, false);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, created.campaignId)).all().length, 0);
  const real = await send(ana, '/api/campaigns', 'POST', { name: 'Outra mesa' });
  assert.equal(real.status, 201);
  const other = await body<CreatedCampaign>(real);
  assert.equal((await ana('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: other.inviteCode }) })).status, 200);
  assert.equal((await ana('/api/me/training', { method: 'DELETE' })).status, 204);
  assert.equal(a.db.select().from(campaigns).where(eq(campaigns.id, other.id)).get() !== undefined, true);
});
