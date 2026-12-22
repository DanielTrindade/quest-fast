import { createHash, randomUUID } from 'node:crypto';
import { and, count, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { campaigns, characters, groupItems, rewardDistributions, type CharacterRow, type Db } from '@quest-fast/db';
import {
  INVENTORY_LIMITS,
  REWARD_REQUEST_CONFLICT,
  applyCoinDelta,
  applyXpGain,
  coinChangeMessage,
  emptyCoins,
  parseRewardDistribution,
  splitCoins,
  type CoinSplit,
  type Coins,
  type RewardCharacterRef,
  type RewardDistributedPayload,
  type RewardDistributionResponse,
  type RewardDistributionSummary,
  type RewardItemSummary,
} from '@quest-fast/shared';
import type { Context } from '../context.ts';
import { recordRewardEvent } from '../events/feed.ts';
import { requireAuth, requireCampaignRole } from '../middleware.ts';

type Failure = { status: 403 | 404 | 409; error: string };
type TransactionOutcome =
  | Failure
  | { status: 200 | 201; response: RewardDistributionResponse; written: boolean };

function failure(status: Failure['status'], error: string): Failure {
  return { status, error };
}

function isFailure(value: unknown): value is Failure {
  return typeof value === 'object' && value !== null && 'status' in value && 'error' in value && !('response' in value);
}

function normalizeCoins(coins: Coins | null | undefined): Coins {
  return { ...emptyCoins(), ...coins };
}

function hasCoins(coins: Coins): boolean {
  return coins.cp > 0 || coins.sp > 0 || coins.ep > 0 || coins.gp > 0 || coins.pp > 0;
}

function campaignCoins(db: Pick<Db, 'select'>, campaignId: string): Coins {
  const row = db.select({ coins: campaigns.coins }).from(campaigns).where(eq(campaigns.id, campaignId)).get();
  return normalizeCoins(row?.coins);
}

function itemCount(db: Pick<Db, 'select'>, campaignId: string): number {
  return db.select({ total: count() }).from(groupItems).where(eq(groupItems.campaignId, campaignId)).get()!.total;
}

function findCharacters(db: Pick<Db, 'select'>, campaignId: string, characterIds: string[]): CharacterRow[] {
  const rows = db
    .select()
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), inArray(characters.id, characterIds)))
    .all();
  return rows;
}

export function rewardRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth, requireCampaignRole('master'));

  routes.post('/', async (c) => {
    const { db, hub } = c.var.deps;
    const { campaignId, user } = c.var;
    const body = await c.req.json().catch(() => null);
    const parsed = parseRewardDistribution(body);
    if ('error' in parsed) return c.json({ error: parsed.error }, 422);
    const distribution = parsed.distribution;
    const requestHash = createHash('sha256').update(JSON.stringify(distribution)).digest('hex');

    const outcome = db.transaction((tx): TransactionOutcome => {
      const existing = tx
        .select()
        .from(rewardDistributions)
        .where(and(eq(rewardDistributions.campaignId, campaignId), eq(rewardDistributions.requestId, distribution.requestId)))
        .get();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          return failure(409, REWARD_REQUEST_CONFLICT);
        }
        return { status: 200, response: existing.result, written: false };
      }

      const rows = findCharacters(tx, campaignId, distribution.characterIds);
      const byId = new Map(rows.map((row) => [row.id, row]));
      const recipients: CharacterRow[] = [];
      for (const id of distribution.characterIds) {
        const row = byId.get(id);
        if (!row) return failure(404, 'Personagem não encontrado.');
        recipients.push(row);
      }

      const reward = distribution.reward ?? null;
      const nextExperience = new Map<string, number>();
      const xpCapped: RewardCharacterRef[] = [];
      if (reward?.kind === 'xp') {
        for (const row of recipients) {
          const applied = applyXpGain(row.experience, reward.xp);
          if ('error' in applied) return failure(409, 'XP inválido.');
          if (applied.capped) xpCapped.push({ id: row.id, name: row.name });
          nextExperience.set(row.id, applied.experience);
        }
      }

      let coinsSummary: CoinSplit | null = null;
      const nextCharacterCoins = new Map<string, Coins>();
      let nextChestCoins: Coins | null = null;
      if (distribution.coins) {
        const split = splitCoins(distribution.coins, recipients.length);
        if ('error' in split) return failure(409, split.error);
        coinsSummary = split;
        for (const row of recipients) {
          const applied = applyCoinDelta(normalizeCoins(row.coins), split.share);
          if ('error' in applied) return failure(409, `${row.name}: ${coinChangeMessage(applied.error)}`);
          nextCharacterCoins.set(row.id, applied.coins);
        }
        if (hasCoins(split.remainder)) {
          const applied = applyCoinDelta(campaignCoins(tx, campaignId), split.remainder);
          if ('error' in applied) return failure(409, `Baú do grupo: ${coinChangeMessage(applied.error)}`);
          nextChestCoins = applied.coins;
        }
      }

      const newItems = distribution.items ?? [];
      if (newItems.length > 0 && itemCount(tx, campaignId) + newItems.length > INVENTORY_LIMITS.itemsPerCampaign) {
        return failure(409, `A campanha chegou ao limite de ${INVENTORY_LIMITS.itemsPerCampaign} itens.`);
      }

      const now = new Date();
      for (const row of recipients) {
        const experience = nextExperience.get(row.id);
        const coins = nextCharacterCoins.get(row.id);
        const pendingMilestones = reward?.kind === 'milestone' ? row.pendingMilestones + 1 : undefined;
        if (experience === undefined && coins === undefined && pendingMilestones === undefined) continue;
        tx.update(characters)
          .set({
            ...(experience === undefined ? {} : { experience }),
            ...(pendingMilestones === undefined ? {} : { pendingMilestones }),
            ...(coins === undefined ? {} : { coins }),
            updatedAt: now,
          })
          .where(and(eq(characters.id, row.id), eq(characters.campaignId, campaignId)))
          .run();
      }
      if (nextChestCoins) {
        tx.update(campaigns).set({ coins: nextChestCoins }).where(eq(campaigns.id, campaignId)).run();
      }

      const characterNames = new Map(recipients.map((row) => [row.id, row.name]));
      const items: RewardItemSummary[] = newItems.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        note: item.note,
        characterId: item.characterId,
        characterName: characterNames.get(item.characterId)!,
      }));
      if (newItems.length > 0) {
        tx.insert(groupItems)
          .values(newItems.map((item) => ({
            id: randomUUID(),
            campaignId,
            characterId: item.characterId,
            name: item.name,
            quantity: item.quantity,
            note: item.note,
            createdAt: now,
            updatedAt: now,
          })))
          .run();
      }

      const charactersSummary = recipients.map((row) => ({ id: row.id, name: row.name }));
      const payload: RewardDistributedPayload = {
        kind: 'reward.distributed',
        characters: charactersSummary,
        reward,
        ...(xpCapped.length > 0 ? { xpCapped } : {}),
        coins: coinsSummary,
        items,
      };
      const event = recordRewardEvent(tx, {
        campaignId,
        userId: user.id,
        userName: user.name,
        payload,
      });
      const summary: RewardDistributionSummary = {
        requestId: distribution.requestId,
        characters: charactersSummary,
        reward,
        ...(xpCapped.length > 0 ? { xpCapped } : {}),
        coins: coinsSummary,
        items,
      };
      const response: RewardDistributionResponse = { distribution: summary, event };
      tx.insert(rewardDistributions).values({
        id: randomUUID(),
        campaignId,
        requestId: distribution.requestId,
        requestHash,
        createdBy: user.id,
        result: response,
        createdAt: now,
      }).run();
      return { status: 201, response, written: true };
    });

    if (isFailure(outcome)) return c.json({ error: outcome.error }, outcome.status);
    if (outcome.written) {
      hub.publish(campaignId, outcome.response.event);
      hub.publishCharactersChanged(campaignId);
      if (distribution.coins || (distribution.items?.length ?? 0) > 0) hub.publishInventoryChanged(campaignId);
    }
    return c.json(outcome.response, outcome.status);
  });

  return routes;
}
