import test from 'node:test';
import assert from 'node:assert/strict';
import type { CampaignDetail, CreatedCampaign, NextSessionResponse } from '@quest-fast/shared';
import { asUser, body, createTestApp, signIn } from '../testing.ts';

const PROFILES = {
  lia: { discordId: '111', name: 'Lia Martins', avatarUrl: null },
  rafael: { discordId: '222', name: 'Rafael', avatarUrl: null },
  outsider: { discordId: '333', name: 'Ana Estranha', avatarUrl: null },
};

async function setup() {
  const app = createTestApp(PROFILES);
  const master = asUser(app, await signIn(app, 'lia'));
  const player = asUser(app, await signIn(app, 'rafael'));
  const outsider = asUser(app, await signIn(app, 'outsider'));
  const campaign = await body<CreatedCampaign>(await master('/api/campaigns', { method: 'POST', body: JSON.stringify({ name: 'Ecos de Phandalin' }) }));
  await player('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: campaign.inviteCode }) });
  return { master, player, outsider, campaign, root: `/api/campaigns/${campaign.id}` };
}

test('the master sets, changes and clears the next session; every member reads it in UTC', async () => {
  const { master, player, campaign, root } = await setup();
  assert.equal(campaign.nextSessionAt, null);
  assert.equal((await body<CampaignDetail>(await master(root))).nextSessionAt, null);

  const set = await master(`${root}/next-session`, { method: 'PATCH', body: JSON.stringify({ nextSessionAt: '2026-12-13T19:00:00-03:00' }) });
  assert.equal(set.status, 200);
  assert.deepEqual(await body<NextSessionResponse>(set), { nextSessionAt: '2026-12-13T22:00:00.000Z' });
  assert.equal((await body<CampaignDetail>(await player(root))).nextSessionAt, '2026-12-13T22:00:00.000Z');

  const changed = await master(`${root}/next-session`, { method: 'PATCH', body: JSON.stringify({ nextSessionAt: '2026-12-20T23:30:00.000Z' }) });
  assert.equal((await body<NextSessionResponse>(changed)).nextSessionAt, '2026-12-20T23:30:00.000Z');

  const cleared = await master(`${root}/next-session`, { method: 'PATCH', body: JSON.stringify({ nextSessionAt: null }) });
  assert.deepEqual(await body<NextSessionResponse>(cleared), { nextSessionAt: null });
  assert.equal((await body<CampaignDetail>(await master(root))).nextSessionAt, null);
});

test('invalid values are refused and only the master sets the next session', async () => {
  const { master, player, outsider, root } = await setup();
  for (const payload of [{}, { nextSessionAt: 'amanhã' }, { nextSessionAt: '2026-02-30T19:00:00Z' }, { nextSessionAt: 12 }]) {
    const refused = await master(`${root}/next-session`, { method: 'PATCH', body: JSON.stringify(payload) });
    assert.equal(refused.status, 422, JSON.stringify(payload));
    assert.ok((await body<{ error: string }>(refused)).error);
  }
  assert.equal((await player(`${root}/next-session`, { method: 'PATCH', body: JSON.stringify({ nextSessionAt: '2026-12-13T22:00:00.000Z' }) })).status, 403);
  assert.equal((await outsider(`${root}/next-session`, { method: 'PATCH', body: JSON.stringify({ nextSessionAt: null }) })).status, 404);
});

test('an archived campaign refuses the next session with 409', async () => {
  const { master, root } = await setup();
  assert.equal((await master(`${root}/archive`, { method: 'POST' })).status, 200);
  const refused = await master(`${root}/next-session`, { method: 'PATCH', body: JSON.stringify({ nextSessionAt: '2026-12-13T22:00:00.000Z' }) });
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), { error: 'Esta mesa está arquivada.' });
});
