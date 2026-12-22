import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { sessionEvents, users } from '@quest-fast/db';
import {
  WORLD_LIMITS,
  type CreatedCampaign,
  type RollPayload,
  type SummaryDraftInput,
  type SummaryDraftResponse,
  type WorldEntryResponse,
  type WorldListResponse,
} from '@quest-fast/shared';
import { asUser, body, createTestApp, signIn } from '../testing.ts';

const PROFILES = {
  lia: { discordId: '111', name: 'Lia Martins', avatarUrl: null },
  rafael: { discordId: '222', name: 'Rafael', avatarUrl: null },
  outsider: { discordId: '333', name: 'Ana Estranha', avatarUrl: null },
};

const PERIOD: SummaryDraftInput = {
  from: '2026-12-13T22:00:00.000Z',
  to: '2026-12-14T02:00:00.000Z',
  timezone: 'America/Sao_Paulo',
};

async function setup() {
  const app = createTestApp(PROFILES);
  const master = asUser(app, await signIn(app, 'lia'));
  const player = asUser(app, await signIn(app, 'rafael'));
  const outsider = asUser(app, await signIn(app, 'outsider'));
  const campaign = await body<CreatedCampaign>(await master('/api/campaigns', { method: 'POST', body: JSON.stringify({ name: 'Ecos de Phandalin' }) }));
  await player('/api/campaigns/join', { method: 'POST', body: JSON.stringify({ code: campaign.inviteCode }) });
  const world = `/api/campaigns/${campaign.id}/world`;
  const draftUrl = `${world}/summary-draft`;
  const idOf = (discordId: string) => app.db.select({ id: users.id }).from(users).where(eq(users.discordId, discordId)).get()!.id;
  const insertEvent = (fields: Partial<typeof sessionEvents.$inferInsert> & { payload: unknown; createdAt: Date }) => {
    const row = { id: randomUUID(), campaignId: campaign.id, userId: idOf('222'), type: 'roll', secret: false, ...fields };
    app.db.insert(sessionEvents).values(row).run();
    return row.id;
  };
  const roll = (createdAt: Date, payload: Partial<RollPayload> = {}, extra: Partial<typeof sessionEvents.$inferInsert> = {}) =>
    insertEvent({
      createdAt,
      ...extra,
      payload: {
        kind: 'roll', expression: '1d20', dice: [{ sides: 20, value: 10 }], modifier: 0, total: 10, mode: 'normal', ...payload,
      },
    });
  return { app, master, player, outsider, campaign, world, draftUrl, roll, insertEvent, idOf };
}

test('only the master generates a draft; non-members get 404 and an archived table 409', async () => {
  const { master, player, outsider, campaign, world, draftUrl } = await setup();
  const payload = JSON.stringify(PERIOD);
  assert.equal((await player(draftUrl, { method: 'POST', body: payload })).status, 403);
  assert.equal((await outsider(draftUrl, { method: 'POST', body: payload })).status, 404);

  const invalid = await master(draftUrl, { method: 'POST', body: JSON.stringify({ ...PERIOD, timezone: 'Mars/Base' }) });
  assert.equal(invalid.status, 422);
  assert.ok((await body<{ error: string; fields: { timezone?: string } }>(invalid)).fields.timezone);
  assert.equal((await master(draftUrl, { method: 'POST', body: JSON.stringify({ ...PERIOD, to: '2026-12-15T22:00:01.000Z' }) })).status, 422);
  assert.equal((await master(draftUrl, { method: 'POST', body: 'não é json' })).status, 422);

  const created = await master(draftUrl, { method: 'POST', body: payload });
  assert.equal(created.status, 201, await created.clone().text());
  const { entry, draft } = await body<SummaryDraftResponse>(created);
  assert.equal(entry.type, 'journal');
  assert.equal(entry.visibility, 'private');
  assert.equal(entry.sessionDate, '2026-12-13');
  assert.match(entry.title, /^Resumo da sessão — 13\/12\/2026$/);
  assert.equal(entry.master?.gmNotes, '');
  assert.deepEqual(entry.master?.viewerIds, []);
  assert.equal(draft.totalEvents, 0);
  assert.equal(draft.truncated, false);

  const listedForPlayer = await body<WorldListResponse>(await player(world));
  assert.equal(listedForPlayer.entries.some((item) => item.id === entry.id), false);
  assert.equal((await player(`${world}/${entry.id}`)).status, 404);
  assert.ok((await body<WorldListResponse>(await master(world))).entries.some((item) => item.id === entry.id));

  assert.equal((await master(`${world}/${entry.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'public' }) })).status, 200);
  const revealed = await body<WorldEntryResponse>(await player(`${world}/${entry.id}`));
  assert.equal(revealed.entry.master, null);
  assert.match(revealed.entry.body, /Sessão de 13\/12\/2026, das 19:00 às 23:00/);

  assert.equal((await master(`/api/campaigns/${campaign.id}/archive`, { method: 'POST' })).status, 200);
  const archived = await master(draftUrl, { method: 'POST', body: payload });
  assert.equal(archived.status, 409);
  assert.deepEqual(await archived.json(), { error: 'Esta mesa está arquivada.' });
});

test('the draft comes from the player projection: secrets and hidden combatants stay out, a monster attack loses its numbers', async () => {
  const { master, draftUrl, roll, insertEvent } = await setup();
  const at = (seconds: number) => new Date(Date.parse(PERIOD.from) + seconds * 1000);

  roll(at(60), { expression: '1d20+3', total: 17 });
  roll(at(61), { expression: '1d100+999', total: 1042 }, { secret: true });
  insertEvent({
    createdAt: at(62), secret: true, type: 'combat.damage', payload: {
      kind: 'combat.damage', encounterId: 'e1', combatantId: 'c1', name: 'Traidor Oculto', source: 'manual',
      amount: 99, hpCurrent: 1, hpMax: 100, band: 'wounded',
    },
  });
  roll(at(63), {
    rollKind: 'attack', attackName: 'Garras Afiadas', characterName: 'Lobo', attackerSource: 'monster',
    expression: '1d20+7', dice: [{ sides: 20, value: 11 }], modifier: 7, total: 18,
    target: { combatantId: 'c2', name: 'Kaelen', source: 'character', hit: true, ac: 15 },
    damage: { expression: '1d6+4', dice: [{ sides: 6, value: 5 }], modifier: 4, total: 9, damageType: 'Cortante' },
  });
  roll(at(64), {
    rollKind: 'attack', attackName: 'Bola de Fogo', characterName: 'Elara', expression: '0', total: 0,
    save: { dc: 13, ability: 'dexterity' },
    targets: [
      { combatantId: 'c3', name: 'Goblin 1', source: 'monster', hit: true, save: { success: false }, damage: 14 },
      { combatantId: 'c4', name: 'Espião Oculto', source: 'monster', hit: true, hidden: true, save: { success: false }, damage: 14 },
    ],
  });
  roll(at(65), {
    rollKind: 'attack', attackName: 'Espada longa', characterName: 'Kaelen', expression: '1d20+5', total: 9,
    target: { combatantId: 'c5', name: 'Goblin 2', source: 'monster', hit: false, ac: 15 },
  });
  insertEvent({
    createdAt: at(66), type: 'combat.ended', payload: {
      kind: 'combat.ended', encounterId: 'e1', encounterName: 'Emboscada', rounds: 2,
      defeated: [{ name: 'Goblin 1', hidden: false }, { name: 'Chefe Oculto', hidden: true }],
    },
  });

  const response = await master(draftUrl, { method: 'POST', body: JSON.stringify(PERIOD) });
  assert.equal(response.status, 201, await response.clone().text());
  const { entry, draft } = await body<SummaryDraftResponse>(response);
  const text = JSON.stringify(entry);
  assert.ok(!text.includes('Traidor Oculto'));
  assert.ok(!text.includes('Chefe Oculto'));
  assert.ok(!text.includes('Espião Oculto'));
  assert.ok(entry.body.includes('Lobo atacou Kaelen com Garras Afiadas; Acertou (CA 15); 9 cortante.'));
  assert.ok(!text.includes('1d20+7'));
  assert.ok(!text.includes('1d6+4'));
  assert.ok(!text.includes('1042'));
  assert.ok(entry.body.includes('Kaelen atacou Goblin 2 com Espada longa; Errou.'));
  assert.equal(entry.body.includes('Goblin 1'), true);
  assert.equal(entry.body.includes('Goblin 2'), true);
  assert.equal(draft.totalEvents, 5);
  assert.equal(draft.includedEvents, 5);
  assert.match(entry.body, /Rafael rolou 1d20\+3: \*\*17\*\*\./);
});

test('the period includes its two ends and the local session date follows the sent timezone', async () => {
  const { master, draftUrl, roll } = await setup();
  const from = '2026-12-14T01:30:00.000Z';
  const to = '2026-12-14T04:00:00.000Z';
  const at = (iso: string) => new Date(iso);
  roll(at('2026-12-14T01:29:59.000Z'), { total: 101 });
  roll(at(from), { total: 102 });
  roll(at(to), { total: 103 });
  roll(at('2026-12-14T04:00:01.000Z'), { total: 104 });

  const response = await master(draftUrl, { method: 'POST', body: JSON.stringify({ from, to, timezone: 'America/Sao_Paulo' }) });
  assert.equal(response.status, 201, await response.clone().text());
  const { entry, draft } = await body<SummaryDraftResponse>(response);
  assert.equal(entry.sessionDate, '2026-12-13');
  assert.equal(entry.title, 'Resumo da sessão — 13/12/2026');
  assert.ok(entry.body.includes('**102**'));
  assert.ok(entry.body.includes('**103**'));
  assert.ok(!entry.body.includes('**101**'));
  assert.ok(!entry.body.includes('**104**'));
  assert.equal(draft.totalEvents, 2);

  const tokyo = await body<SummaryDraftResponse>(await master(draftUrl, { method: 'POST', body: JSON.stringify({ from, to, timezone: 'Asia/Tokyo' }) }));
  assert.equal(tokyo.entry.sessionDate, '2026-12-14');
  assert.equal(tokyo.entry.title, 'Resumo da sessão — 14/12/2026');
});

test('the draft cuts the event list and the text at the limits and says so', async () => {
  const { master, draftUrl, roll, insertEvent } = await setup();
  for (let index = 0; index < 2; index += 1) {
    roll(new Date(PERIOD.from), {
      rollKind: 'attack', attackerSource: 'monster', attackName: `Garras ${index}`, expression: '1d20+5', total: 18,
    });
  }
  roll(new Date(PERIOD.from), { total: 999 }, { secret: true });
  roll(new Date(PERIOD.from), {
    rollKind: 'attack', attackName: 'Sopro', expression: '0', total: 0, save: { dc: 13, ability: 'dexterity' },
    targets: [{ combatantId: 'c9', name: 'Espião Oculto', source: 'monster', hit: true, hidden: true }],
  });
  for (let index = 0; index < 205; index += 1) {
    roll(new Date(Date.parse(PERIOD.from) + index * 1000), { total: index });
  }
  const many = await body<SummaryDraftResponse>(await master(draftUrl, { method: 'POST', body: JSON.stringify(PERIOD) }));
  assert.equal(many.draft.totalEvents, 207);
  assert.equal(many.draft.includedEvents, 200);
  assert.equal(many.draft.truncated, true);
  assert.equal(many.draft.droppedByLimit, 7);
  assert.equal(many.draft.droppedByText, 0);
  assert.ok(many.entry.body.includes('> **Corte:** 7 eventos não couberam no limite de 200 eventos.'));
  assert.equal(many.entry.body.length <= WORLD_LIMITS.text, true);

  const longPeriod = { from: '2026-12-16T00:00:00.000Z', to: '2026-12-16T02:00:00.000Z', timezone: 'UTC' };
  insertEvent({
    createdAt: new Date(longPeriod.from),
    payload: {
      kind: 'roll', rollKind: 'attack', attackName: `Golpe ${'x'.repeat(WORLD_LIMITS.text + 100)}`, characterName: 'Rafael',
      expression: '1d20', dice: [{ sides: 20, value: 10 }], modifier: 0, total: 10, mode: 'normal',
    },
  });
  const long = await body<SummaryDraftResponse>(await master(draftUrl, { method: 'POST', body: JSON.stringify(longPeriod) }));
  assert.equal(long.draft.truncated, true);
  assert.equal(long.draft.droppedByText, 1);
  assert.equal(long.entry.body.length <= WORLD_LIMITS.text, true);
  assert.ok(long.entry.body.includes('1 evento não coube no limite de 20.000 caracteres.'));
});
