import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { assets, characters, combatants, encounters, users, type Db } from '@quest-fast/db';
import { effectiveAc, effectiveHpMax, passivePerception, type CombatEffect, type PartyMember, type PartyResponse } from '@quest-fast/shared';
import type { AssetStore } from '../assets/store.ts';
import type { Context } from '../context.ts';
import { requireAuth, requireCampaignRole } from '../middleware.ts';

/** The effects each character is under in the campaign's running fight, by character. */
function activeEffects(db: Db, campaignId: string): Map<string, CombatEffect[]> {
  const rows = db
    .select({ characterId: combatants.characterId, effects: combatants.effects })
    .from(combatants)
    .innerJoin(encounters, eq(encounters.id, combatants.encounterId))
    .where(and(eq(encounters.campaignId, campaignId), eq(encounters.status, 'active'), eq(combatants.source, 'character')))
    .all();
  return new Map(rows.flatMap(({ characterId, effects }) => (characterId ? [[characterId, effects] as const] : [])));
}

/** Every active character, with the numbers that count right now. */
function readParty(db: Db, store: AssetStore, campaignId: string): PartyMember[] {
  const effectsOf = activeEffects(db, campaignId);
  return db
    .select({ sheet: characters, ownerName: users.name, avatarPath: assets.path })
    .from(characters)
    .innerJoin(users, eq(users.id, characters.ownerId))
    .leftJoin(assets, eq(assets.id, characters.avatarAssetId))
    .where(and(eq(characters.campaignId, campaignId), eq(characters.active, true)))
    .orderBy(characters.createdAt, characters.id)
    .all()
    .map(({ sheet, ownerName, avatarPath }) => {
      const effects = effectsOf.get(sheet.id) ?? [];
      return {
        id: sheet.id,
        name: sheet.name,
        class: sheet.class,
        level: sheet.level,
        ownerId: sheet.ownerId,
        ownerName,
        avatarUrl: avatarPath ? store.urlFor(avatarPath) : null,
        acBase: sheet.ac,
        ac: effectiveAc(sheet.ac, effects),
        hpMax: effectiveHpMax(sheet.hp, effects),
        hpCurrent: sheet.hpCurrent,
        hpTemp: sheet.hpTemp,
        passivePerception: passivePerception(sheet),
        conditions: sheet.conditions,
        concentrating: sheet.concentrating,
        heroicInspiration: sheet.heroicInspiration,
      };
    });
}

/** The group at a glance, for the master alone. Read-only: play changes the sheet and the fight. */
export function partyRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth);

  routes.get('/', requireCampaignRole('master'), (c) => {
    const { db, assets: store } = c.var.deps;
    return c.json({ party: readParty(db, store, c.var.campaignId) } satisfies PartyResponse);
  });

  return routes;
}
