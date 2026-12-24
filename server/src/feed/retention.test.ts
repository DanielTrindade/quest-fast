import test from 'node:test';
import assert from 'node:assert/strict';
import { campaigns, sessionEvents, users } from '@quest-fast/db';
import { createTestDb } from '../testing.ts';
import { formatFeedRetentionReport, measureFeedRetention } from './retention.ts';

const payloadFor = (total: number) => ({
  expression: '1d20+1',
  total,
  marker: 'conteudo-do-evento',
});

function seedEvents() {
  const db = createTestDb();
  db.insert(users).values({ id: 'u1', discordId: 'd1', name: 'Pessoa Secreta', avatarUrl: null }).run();
  db.insert(campaigns).values({ id: 'c1', name: 'Campanha Secreta', inviteCode: 'AAAAAA' }).run();
  db.insert(campaigns).values({ id: 'c2', name: 'Outra Campanha', inviteCode: 'BBBBBB' }).run();
  for (let index = 0; index < 120; index++) {
    db.insert(sessionEvents)
      .values({
        id: `event-c1-${index}`,
        campaignId: 'c1',
        userId: 'u1',
        type: 'roll',
        secret: false,
        payload: payloadFor(index),
        createdAt: new Date(1_700_000_000_000 + Math.floor(index / 10) * 1000),
      })
      .run();
  }
  for (let index = 0; index < 2; index++) {
    db.insert(sessionEvents)
      .values({
        id: `event-c2-${index}`,
        campaignId: 'c2',
        userId: 'u1',
        type: 'roll',
        secret: false,
        payload: payloadFor(index),
        createdAt: new Date(1_700_000_000_000 + index * 1000),
      })
      .run();
  }
  return db;
}

test('measures events, payload bytes and page times per campaign', () => {
  const db = seedEvents();
  const report = measureFeedRetention(db, { databaseBytes: 4096, limit: 50, runs: 2 });

  assert.equal(report.databaseBytes, 4096);
  assert.equal(report.pageLimit, 50);
  assert.equal(report.runs, 2);
  assert.deepEqual(
    report.campaigns.map((campaign) => ({ campaignId: campaign.campaignId, events: campaign.events })),
    [
      { campaignId: 'c1', events: 120 },
      { campaignId: 'c2', events: 2 },
    ],
  );

  const big = report.campaigns[0]!;
  const small = report.campaigns[1]!;
  const expectedBigBytes = Array.from({ length: 120 }, (_, index) => Buffer.byteLength(JSON.stringify(payloadFor(index)), 'utf8')).reduce(
    (sum, size) => sum + size,
    0,
  );
  const expectedSmallBytes = Array.from({ length: 2 }, (_, index) => Buffer.byteLength(JSON.stringify(payloadFor(index)), 'utf8')).reduce(
    (sum, size) => sum + size,
    0,
  );
  assert.equal(big.payloadBytes, expectedBigBytes);
  assert.equal(small.payloadBytes, expectedSmallBytes);
  assert.equal(big.firstPageMs >= 0, true);
  assert.equal(big.deepPageMs !== null && big.deepPageMs >= 0, true);
  assert.equal(small.firstPageMs >= 0, true);
  assert.equal(small.deepPageMs, null);
});

test('formatted report exposes only campaign ids, counts, bytes and times', () => {
  const db = seedEvents();
  const report = measureFeedRetention(db, { databaseBytes: 4096, limit: 50, runs: 1 });
  const output = formatFeedRetentionReport(report);

  assert.match(output, /Tamanho do banco: 4096 bytes/);
  assert.match(output, /c1: 120 eventos, \d+ bytes de payload/);
  assert.match(output, /c2: 2 eventos, \d+ bytes de payload/);
  for (const secret of ['Campanha Secreta', 'Outra Campanha', 'Pessoa Secreta', 'conteudo-do-evento', 'd20']) {
    assert.equal(output.includes(secret), false);
  }
});
