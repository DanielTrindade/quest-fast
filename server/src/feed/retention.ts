import { asc, eq, sql } from 'drizzle-orm';
import { sessionEvents, type Db } from '@quest-fast/db';
import { readFeed } from '../events/feed.ts';

export type CampaignFeedMeasurement = {
  campaignId: string;
  events: number;
  payloadBytes: number;
  firstPageMs: number;
  deepPageMs: number | null;
};

export type FeedRetentionReport = {
  databaseBytes: number;
  pageLimit: number;
  runs: number;
  campaigns: CampaignFeedMeasurement[];
};

export type FeedRetentionOptions = {
  databaseBytes: number;
  limit?: number;
  runs?: number;
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function timeReadFeed(db: Db, campaignId: string, limit: number, before: string | undefined, runs: number): number {
  const samples: number[] = [];
  for (let run = 0; run < runs; run++) {
    const started = performance.now();
    readFeed(db, campaignId, 'master', { limit, before });
    samples.push(performance.now() - started);
  }
  return median(samples);
}

function deepCursor(db: Db, campaignId: string, limit: number): string | undefined {
  return db
    .select({ id: sessionEvents.id })
    .from(sessionEvents)
    .where(eq(sessionEvents.campaignId, campaignId))
    .orderBy(asc(sessionEvents.createdAt), sql`${sessionEvents}.rowid asc`)
    .limit(1)
    .offset(limit)
    .get()?.id;
}

export function measureFeedRetention(db: Db, options: FeedRetentionOptions): FeedRetentionReport {
  const limit = options.limit ?? 50;
  const runs = options.runs ?? 3;
  const totals = db
    .select({
      campaignId: sessionEvents.campaignId,
      events: sql<number>`count(*)`,
      payloadBytes: sql<number>`coalesce(sum(length(cast(${sessionEvents.payload} as blob))), 0)`,
    })
    .from(sessionEvents)
    .groupBy(sessionEvents.campaignId)
    .all()
    .map((row) => ({
      campaignId: row.campaignId,
      events: Number(row.events),
      payloadBytes: Number(row.payloadBytes),
    }))
    .sort((a, b) => b.events - a.events || a.campaignId.localeCompare(b.campaignId));

  const campaigns = totals.map((total) => {
    const cursor = deepCursor(db, total.campaignId, limit);
    return {
      ...total,
      firstPageMs: timeReadFeed(db, total.campaignId, limit, undefined, runs),
      deepPageMs: cursor === undefined ? null : timeReadFeed(db, total.campaignId, limit, cursor, runs),
    };
  });

  return { databaseBytes: options.databaseBytes, pageLimit: limit, runs, campaigns };
}

function formatTime(ms: number | null): string {
  return ms === null ? 'n/a' : `${ms.toFixed(2)} ms`;
}

export function formatFeedRetentionReport(report: FeedRetentionReport): string {
  const lines = [
    `Tamanho do banco: ${report.databaseBytes} bytes`,
    `Página: limite ${report.pageLimit} eventos; tempos = mediana de ${report.runs} leituras como mestre`,
    `Campanhas com eventos: ${report.campaigns.length}`,
  ];
  for (const campaign of report.campaigns) {
    lines.push(
      `  ${campaign.campaignId}: ${campaign.events} eventos, ${campaign.payloadBytes} bytes de payload, primeira página ${formatTime(campaign.firstPageMs)}, página funda ${formatTime(campaign.deepPageMs)}`,
    );
  }
  return lines.join('\n');
}
