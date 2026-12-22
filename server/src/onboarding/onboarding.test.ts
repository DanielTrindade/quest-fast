import test from 'node:test';
import assert from 'node:assert/strict';
import type { CreatedCampaign, OnboardingResponse } from '@quest-fast/shared';
import { asUser, body, createTestApp, signIn, testImageBytes } from '../testing.ts';
import { sheet } from '../combat/test-setup.ts';

const PROFILES = {
  lia: { discordId: '111', name: 'Lia Martins', avatarUrl: null },
  rafael: { discordId: '222', name: 'Rafael Costa', avatarUrl: null },
};

type Request = ReturnType<typeof asUser>;

async function setup() {
  const a = createTestApp(PROFILES);
  const lia = asUser(a, await signIn(a, 'lia'));
  const rafael = asUser(a, await signIn(a, 'rafael'));
  return { a, lia, rafael };
}

async function read(request: Request) {
  const response = await request('/api/me/onboarding');
  assert.equal(response.status, 200);
  return body<OnboardingResponse>(response);
}

function patch(request: Request, payload: unknown) {
  return request('/api/me/onboarding', { method: 'PATCH', body: JSON.stringify(payload) });
}

const done = (state: OnboardingResponse) => state.steps.filter((step) => step.done).map((step) => step.id);

test('without a session the onboarding answers 401', async () => {
  const { a } = await setup();
  assert.equal((await a.app.request('/api/me/onboarding')).status, 401);
  const response = await a.app.request('/api/me/onboarding', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tourCompleted: true }),
  });
  assert.equal(response.status, 401);
});

test('a new account has not seen the tour and has only signed in', async () => {
  const { lia } = await setup();
  const state = await read(lia);
  assert.deepEqual(state.onboarding, { role: null, tourCompletedAt: null, hintsSeen: [], inviteSharedAt: null, trainingCompletedAt: null });
  assert.deepEqual(done(state), ['sign-in']);
  assert.equal(state.playerCampaignId, null);
  assert.equal(state.masterCampaignId, null);
});

test('finishing the tour stores the role and survives a new read', async () => {
  const { lia } = await setup();
  const response = await patch(lia, { role: 'master', tourCompleted: true });
  assert.equal(response.status, 200);
  const state = await read(lia);
  assert.equal(state.onboarding.role, 'master');
  assert.ok(state.onboarding.tourCompletedAt);
  assert.deepEqual(state.steps.map((step) => step.id), ['sign-in', 'create-campaign', 'invite', 'scene', 'train']);
});

test('a hint is marked once, and restarting the tour brings it back', async () => {
  const { lia } = await setup();
  await patch(lia, { hintSeen: 'table', tourCompleted: true });
  await patch(lia, { hintSeen: 'table' });
  assert.deepEqual((await read(lia)).onboarding.hintsSeen, ['table']);

  await patch(lia, { restartTour: true });
  const state = await read(lia);
  assert.deepEqual(state.onboarding.hintsSeen, []);
  assert.equal(state.onboarding.tourCompletedAt, null);
});

test('an invalid patch is refused without changing anything', async () => {
  const { lia } = await setup();
  for (const payload of [{}, { role: 'admin' }, { hintSeen: 'map' }, { tourCompletedAt: '2020-01-01' }, 'texto']) {
    const response = await patch(lia, payload);
    assert.equal(response.status, 422);
    assert.match((await body<{ error: string }>(response)).error, /onboarding/);
  }
  assert.deepEqual((await read(lia)).onboarding, { role: null, tourCompletedAt: null, hintsSeen: [], inviteSharedAt: null, trainingCompletedAt: null });
});

test('one account cannot change another account onboarding', async () => {
  const { lia, rafael } = await setup();
  await patch(rafael, { role: 'player', tourCompleted: true, hintSeen: 'first-steps' });
  assert.deepEqual((await read(lia)).onboarding, { role: null, tourCompletedAt: null, hintsSeen: [], inviteSharedAt: null, trainingCompletedAt: null });
});

test('the steps follow what each account did, and only that', async () => {
  const { lia, rafael } = await setup();
  await patch(lia, { role: 'master' });
  await patch(rafael, { role: 'player' });

  const created = await lia('/api/campaigns', { method: 'POST', body: JSON.stringify({ name: 'Ecos de Phandalin' }) });
  const campaign = await body<CreatedCampaign>(created);
  assert.deepEqual(done(await read(lia)), ['sign-in', 'create-campaign']);
  // The master's campaign is not the player's progress.
  assert.deepEqual(done(await read(rafael)), ['sign-in']);

  await rafael('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: campaign.inviteCode }) });
  const root = `/api/campaigns/${campaign.id}`;
  await rafael(`${root}/characters`, { method: 'POST', body: JSON.stringify(sheet('Kaelen')) });
  await rafael(`${root}/rolls`, { method: 'POST', body: JSON.stringify({ expression: '1d20' }) });

  const player = await read(rafael);
  assert.deepEqual(done(player), ['sign-in', 'join', 'character', 'roll']);
  assert.equal(player.playerCampaignId, campaign.id);
  assert.equal(player.masterCampaignId, null);

  const form = new FormData();
  form.set('name', 'Estrada do vale');
  form.set('image', new Blob([await testImageBytes('png', 600, 400)], { type: 'image/png' }), 'mapa.png');
  const scene = await lia(`${root}/scenes`, { method: 'POST', body: form });
  assert.equal(scene.status, 201);

  const master = await read(lia);
  assert.deepEqual(done(master), ['sign-in', 'create-campaign', 'invite', 'scene']);
  assert.equal(master.masterCampaignId, campaign.id);
  // Rafael rolled in Lia's campaign; that does not mark her roll.
  await patch(lia, { role: 'both' });
  assert.deepEqual(done(await read(lia)), ['sign-in', 'create-campaign', 'invite']);
});

test('sharing the invite marks the step before anyone joins, and only for that account', async () => {
  const { lia, rafael } = await setup();
  await patch(lia, { role: 'master' });
  await lia('/api/campaigns', { method: 'POST', body: JSON.stringify({ name: 'Ecos de Phandalin' }) });
  assert.deepEqual(done(await read(lia)), ['sign-in', 'create-campaign']);

  const response = await patch(lia, { inviteShared: true });
  assert.equal(response.status, 200);
  const state = await read(lia);
  assert.ok(state.onboarding.inviteSharedAt);
  assert.deepEqual(done(state), ['sign-in', 'create-campaign', 'invite']);
  assert.equal((await read(rafael)).onboarding.inviteSharedAt, null);
});

test('an archived campaign is not where the first steps lead', async () => {
  const { lia, rafael } = await setup();
  const created = await lia('/api/campaigns', { method: 'POST', body: JSON.stringify({ name: 'Mesa antiga' }) });
  const campaign = await body<CreatedCampaign>(created);
  await rafael('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: campaign.inviteCode }) });
  assert.equal((await read(rafael)).playerCampaignId, campaign.id);

  assert.equal((await lia(`/api/campaigns/${campaign.id}/archive`, { method: 'POST' })).status, 200);
  const player = await read(rafael);
  assert.equal(player.playerCampaignId, null);
  assert.equal((await read(lia)).masterCampaignId, null);
  assert.ok(!done(player).includes('join'));
});

test('patches in flight at the same time keep each other\'s changes', async () => {
  const { lia } = await setup();
  const responses = await Promise.all([
    patch(lia, { role: 'master', tourCompleted: true }),
    patch(lia, { hintSeen: 'table' }),
    patch(lia, { hintSeen: 'world' }),
  ]);
  assert.deepEqual(responses.map((response) => response.status), [200, 200, 200]);
  const state = (await read(lia)).onboarding;
  assert.equal(state.role, 'master');
  assert.ok(state.tourCompletedAt);
  assert.deepEqual([...state.hintsSeen].sort(), ['table', 'world']);
});
