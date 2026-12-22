import test from 'node:test';
import assert from 'node:assert/strict';
import type { RollPayload, SessionEvent } from './api.ts';
import {
  SESSION_SUMMARY_LIMITS,
  buildSessionSummary,
  escapeMarkdown,
  parseSummaryDraftInput,
} from './session-summary.ts';

function rollEvent(id: string, createdAt: string, fields: Partial<RollPayload> & { userName?: string; secret?: boolean } = {}): SessionEvent {
  const { userName = 'Rafael', secret = false, ...payload } = fields;
  return {
    id,
    campaignId: 'c1',
    userId: 'u1',
    userName,
    type: 'roll',
    secret,
    createdAt,
    payload: {
      kind: 'roll',
      expression: '1d20',
      dice: [{ sides: 20, value: 10 }],
      modifier: 0,
      total: 10,
      mode: 'normal',
      ...payload,
    },
  };
}

const period = { from: '2026-12-13T22:00:00.000Z', to: '2026-12-14T02:00:00.000Z', timezone: 'America/Sao_Paulo' };

test('a session summary needs a valid period and timezone', () => {
  const valid = parseSummaryDraftInput(period);
  assert.ok('input' in valid);
  assert.equal(valid.input.from, '2026-12-13T22:00:00.000Z');

  const errorsOf = (raw: unknown) => {
    const parsed = parseSummaryDraftInput(raw);
    assert.ok('errors' in parsed);
    return parsed.errors;
  };
  assert.ok(errorsOf({ ...period, from: '' }).from);
  assert.ok(errorsOf({ ...period, from: '2026-02-30T19:00:00Z' }).from);
  assert.ok(errorsOf({ ...period, to: 'ontem' }).to);
  assert.ok(errorsOf({ ...period, timezone: 'Mars/Base' }).timezone);
  assert.ok(errorsOf({ ...period, timezone: '' }).timezone);
  assert.ok(errorsOf({ ...period, to: period.from }).to);
  assert.ok(errorsOf({ ...period, to: '2026-12-13T21:00:00.000Z' }).to);
  assert.ok(errorsOf({ ...period, to: '2026-12-14T22:00:01.000Z' }).to);
  assert.ok('input' in parseSummaryDraftInput({ ...period, to: '2026-12-14T22:00:00.000Z' }));
});

test('the draft title and date come from the local day in the chosen timezone', () => {
  const summary = buildSessionSummary({
    ...period,
    from: '2026-12-14T01:30:00.000Z',
    to: '2026-12-14T04:00:00.000Z',
    events: [rollEvent('e1', '2026-12-14T01:40:00.000Z', { userName: 'Lia Martins', total: 14 })],
  });
  assert.equal(summary.title, 'Resumo da sessão — 13/12/2026');
  assert.equal(summary.sessionDate, '2026-12-13');
  assert.match(summary.body, /Sessão de 13\/12\/2026 22:30 a 14\/12\/2026 01:00 \(fuso America\/Sao_Paulo\)\./);
  assert.match(summary.body, /- 22:40 — Lia Martins rolou 1d20: \*\*14\*\*\./);
  assert.equal(summary.totalEvents, 1);
  assert.equal(summary.includedEvents, 1);
  assert.equal(summary.truncated, false);
});

test('the same summary renders the same text in another timezone', () => {
  const events = [rollEvent('e1', '2026-12-13T22:05:00.000Z', { total: 7 })];
  const saoPaulo = buildSessionSummary({ events, ...period });
  const tokyo = buildSessionSummary({ events, from: period.from, to: period.to, timezone: 'Asia/Tokyo' });
  assert.notEqual(saoPaulo.body, tokyo.body);
  assert.equal(saoPaulo.body, buildSessionSummary({ events, ...period }).body);
  assert.match(saoPaulo.body, /- 19:05 — Rafael rolou 1d20: \*\*7\*\*\./);
  assert.match(tokyo.body, /Sessão de 14\/12\/2026, das 07:00 às 11:00/);
  assert.match(tokyo.body, /- 07:05 —/);
});

test('secret events stay out and a redacted monster attack tells only the outcome', () => {
  const summary = buildSessionSummary({
    ...period,
    events: [
      rollEvent('visible', '2026-12-13T22:10:00.000Z', { total: 17 }),
      rollEvent('secret', '2026-12-13T22:11:00.000Z', { userName: 'Mestre Sombrio', expression: '1d20+99', total: 119, secret: true }),
      rollEvent('redacted', '2026-12-13T22:12:00.000Z', {
        userName: 'Goblin', rollKind: 'attack', attackerSource: 'monster', characterName: 'Goblin', attackName: 'Cimitarra', expression: '', dice: [], modifier: 0, total: 0, redacted: true,
        target: { combatantId: 'c', name: 'Kaelen', source: 'character', hit: true },
        damage: { expression: '', dice: [], modifier: 0, total: 7, damageType: 'Cortante' },
      }),
    ],
  });
  assert.equal(summary.totalEvents, 2);
  assert.equal(summary.includedEvents, 2);
  assert.match(summary.body, /Rafael rolou 1d20: \*\*17\*\*/);
  assert.ok(!summary.body.includes('Mestre Sombrio'));
  assert.ok(!summary.body.includes('119'));
  assert.ok(summary.body.includes('Goblin atacou Kaelen com Cimitarra; Acertou; 7 cortante.'));
});

test('names are escaped so they cannot inject markdown', () => {
  assert.equal(escapeMarkdown('Rafael *Sombra* [x](y)\n**chefe**'), 'Rafael \\*Sombra\\* \\[x\\]\\(y\\) \\*\\*chefe\\*\\*');
  const summary = buildSessionSummary({
    ...period,
    events: [
      rollEvent('e1', '2026-12-13T22:10:00.000Z', {
        userName: 'Rafael *Sombra*', characterName: 'Rafael *Sombra*', rollKind: 'skill', skill: 'perception', total: 18,
      }),
    ],
  });
  assert.ok(summary.body.includes('Rafael \\*Sombra\\* teste de Percepção: **18**.'));
  assert.ok(!summary.body.includes('Rafael *Sombra*'));
});

test('attack and combat events read as deterministic sentences', () => {
  const events: SessionEvent[] = [
    rollEvent('a1', '2026-12-13T22:10:00.000Z', {
      characterName: 'Kaelen', rollKind: 'attack', attackName: 'Espada longa', expression: '1d20+5', total: 18, target: { combatantId: 'c', name: 'Goblin 1', source: 'monster', hit: true, ac: 15 },
      critical: true, damage: { expression: '2d8+3', dice: [], modifier: 3, total: 19, damageType: 'Cortante' },
    }),
    rollEvent('a2', '2026-12-13T22:11:00.000Z', {
      characterName: 'Elara', rollKind: 'attack', attackName: 'Bola de Fogo', expression: '0', total: 0, save: { dc: 13, ability: 'dexterity' },
      targets: [
        { combatantId: 'c1', name: 'Goblin 1', source: 'monster', hit: true, save: { success: false }, damage: 14 },
        { combatantId: 'c2', name: 'Kaelen', source: 'character', hit: true, save: { success: true }, damage: 0 },
      ],
    }),
    {
      id: 's1', campaignId: 'c1', userId: 'u1', userName: 'Lia Martins', type: 'spell.cast', secret: false, createdAt: '2026-12-13T22:12:00.000Z',
      payload: { kind: 'spell.cast', characterId: 'ch1', characterName: 'Lyra', spellName: 'Escudo Arcano', spellLevel: 1, circle: 1, concentration: true },
    },
    {
      id: 'c1', campaignId: 'c1', userId: 'u1', userName: 'Lia Martins', type: 'combat.ended', secret: false, createdAt: '2026-12-13T22:13:00.000Z',
      payload: { kind: 'combat.ended', encounterId: 'en1', encounterName: 'Emboscada', rounds: 3, defeated: [{ name: 'Goblin 1', hidden: false }] },
    },
    {
      id: 'c2', campaignId: 'c1', userId: 'u1', userName: 'Lia Martins', type: 'combat.damage', secret: false, createdAt: '2026-12-13T22:14:00.000Z',
      payload: { kind: 'combat.damage', encounterId: 'en1', combatantId: 'ct1', name: 'Kaelen', source: 'character', amount: 8, hpCurrent: 12, hpMax: 20, band: 'wounded' },
    },
  ];
  const body = buildSessionSummary({ ...period, events }).body;
  assert.ok(body.includes('Kaelen atacou Goblin 1 com Espada longa; Acertou (CA 15); crítico; 19 cortante (2d8+3).'));
  assert.ok(body.includes('Elara usou Bola de Fogo em Goblin 1 e Kaelen; CD 13 de Destreza'));
  assert.ok(body.includes('Goblin 1: Falhou, 14 de dano'));
  assert.ok(body.includes('Kaelen: Passou, sem dano'));
  assert.ok(body.includes('Lyra conjurou Escudo Arcano no 1º círculo. Concentrando-se.'));
  assert.ok(body.includes('Combate encerrado: Emboscada, 3 rodadas. Derrotados: Goblin 1.'));
  assert.ok(body.includes('Kaelen sofreu 8 de dano (12/20).'));
});

test('an empty period still produces a valid private diary body', () => {
  const summary = buildSessionSummary({ ...period, events: [] });
  assert.equal(summary.totalEvents, 0);
  assert.equal(summary.includedEvents, 0);
  assert.equal(summary.truncated, false);
  assert.ok(summary.body.includes('Nenhum evento visível aconteceu no período.'));
});

test('more events than the count limit are cut with a warning', () => {
  const events = Array.from({ length: SESSION_SUMMARY_LIMITS.maxEvents + 3 }, (_, index) =>
    rollEvent(`e${index}`, new Date(Date.parse(period.from) + index * 1000).toISOString(), { total: index }),
  );
  const summary = buildSessionSummary({ ...period, events });
  assert.equal(summary.totalEvents, SESSION_SUMMARY_LIMITS.maxEvents + 3);
  assert.equal(summary.includedEvents, SESSION_SUMMARY_LIMITS.maxEvents);
  assert.equal(summary.droppedByLimit, 3);
  assert.equal(summary.droppedByText, 0);
  assert.equal(summary.truncated, true);
  assert.ok(summary.body.includes('> **Corte:** 3 eventos não couberam no limite de 200 eventos.'));
  assert.equal(summary.body.split('\n').filter((line) => line.startsWith('- ')).length, SESSION_SUMMARY_LIMITS.maxEvents);
});

test('the text limit cuts events and the body never passes the world entry limit', () => {
  const events = Array.from({ length: 5 }, (_, index) =>
    rollEvent(`e${index}`, new Date(Date.parse(period.from) + index * 1000).toISOString(), { userName: `${index}:${'a'.repeat(6000)}` }),
  );
  const summary = buildSessionSummary({ ...period, events });
  assert.equal(summary.totalEvents, 5);
  assert.ok(summary.includedEvents > 0 && summary.includedEvents < 5);
  assert.equal(summary.droppedByText, 5 - summary.includedEvents);
  assert.equal(summary.droppedByLimit, 0);
  assert.equal(summary.truncated, true);
  assert.ok(summary.body.length <= SESSION_SUMMARY_LIMITS.maxText);
  assert.match(summary.body, /> \*\*Corte:\*\* \d+ eventos não couberam no limite de 20\.000 caracteres\./);

  const oneHuge = buildSessionSummary({
    ...period,
    events: [rollEvent('huge', period.from, { userName: 'a'.repeat(SESSION_SUMMARY_LIMITS.maxText + 50) })],
  });
  assert.equal(oneHuge.includedEvents, 0);
  assert.equal(oneHuge.droppedByText, 1);
  assert.ok(oneHuge.body.includes('1 evento não coube no limite de 20.000 caracteres.'));
  assert.ok(oneHuge.body.length <= SESSION_SUMMARY_LIMITS.maxText);
});
