import { randomUUID } from 'node:crypto';
import { and, asc, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { campaigns, characters, groupItems, type CharacterRow, type Db, type GroupItemRow } from '@quest-fast/db';
import {
  INVENTORY_LIMITS,
  applyCoinDelta,
  coinChangeMessage,
  emptyCoins,
  moveItemQuantity,
  negateCoins,
  parseCoinDelta,
  parseInventoryItem,
  parseInventoryItemPatch,
  parseInventoryTransfer,
  type Coins,
  type InventoryItemView,
  type InventoryView,
} from '@quest-fast/shared';
import type { Context } from '../context.ts';
import { requireAuth, requireCampaignRole } from '../middleware.ts';
import { fail, isInputError, withInput } from '../validation.ts';

type Failure = { status: 403 | 404 | 409; error: string };

function failure(status: Failure['status'], error: string): Failure {
  return { status, error };
}

function isFailure(value: unknown): value is Failure {
  return typeof value === 'object' && value !== null && 'status' in value && 'error' in value;
}

function recordOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function normalizeCoins(coins: Coins | null | undefined): Coins {
  return { ...emptyCoins(), ...coins };
}

function toItemView(row: GroupItemRow): InventoryItemView {
  return { id: row.id, characterId: row.characterId, name: row.name, quantity: row.quantity, note: row.note };
}

function findItem(db: Pick<Db, 'select'>, campaignId: string, itemId: string): GroupItemRow | undefined {
  return db
    .select()
    .from(groupItems)
    .where(and(eq(groupItems.campaignId, campaignId), eq(groupItems.id, itemId)))
    .get();
}

function findCharacter(db: Pick<Db, 'select'>, campaignId: string, characterId: string): CharacterRow | undefined {
  return db
    .select()
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), eq(characters.id, characterId)))
    .get();
}

function campaignCoins(db: Pick<Db, 'select'>, campaignId: string): Coins {
  const row = db
    .select({ coins: campaigns.coins })
    .from(campaigns)
    .where(eq(campaigns.id, campaignId))
    .get();
  return normalizeCoins(row?.coins);
}

function itemCount(db: Pick<Db, 'select'>, campaignId: string): number {
  return db
    .select({ total: count() })
    .from(groupItems)
    .where(eq(groupItems.campaignId, campaignId))
    .get()!.total;
}

function loadInventory(db: Pick<Db, 'select'>, campaignId: string): InventoryView {
  const items = db
    .select()
    .from(groupItems)
    .where(eq(groupItems.campaignId, campaignId))
    .orderBy(asc(groupItems.name), asc(groupItems.createdAt), asc(groupItems.id))
    .all()
    .map(toItemView);
  return { coins: campaignCoins(db, campaignId), items };
}

function itemLimitFailure(): Failure {
  return failure(409, `A campanha chegou ao limite de ${INVENTORY_LIMITS.itemsPerCampaign} itens.`);
}

function ownCharacter(db: Pick<Db, 'select'>, campaignId: string, characterId: string, userId: string): { character: CharacterRow } | Failure {
  const character = findCharacter(db, campaignId, characterId);
  if (!character) return failure(404, 'Personagem não encontrado.');
  if (character.ownerId !== userId) {
    return failure(403, 'Apenas o dono do personagem pode mover itens ou moedas de/para a ficha.');
  }
  return { character };
}

function characterItemFailure(db: Pick<Db, 'select'>, campaignId: string, item: GroupItemRow, userId: string, error: string): Failure | null {
  if (!item.characterId) return null;
  const character = findCharacter(db, campaignId, item.characterId);
  if (character?.ownerId === userId) return null;
  return failure(403, error);
}

export function inventoryRoutes() {
  const routes = new Hono<Context>();
  routes.use('*', requireAuth, requireCampaignRole());

  routes.get('/', (c) => {
    const { db } = c.var.deps;
    return c.json({ inventory: loadInventory(db, c.var.campaignId) });
  });

  routes.post('/items', async (c) => {
    const { db, hub } = c.var.deps;
    const { campaignId, user } = c.var;
    const body = await c.req.json().catch(() => null);
    const result = await withInput(() => {
      const parsed = parseInventoryItem(body);
      if ('errors' in parsed) fail(Object.values(parsed.errors)[0] ?? 'Item inválido.');
      const rawCharacterId = recordOf(body).characterId;
      let characterId: string | null = null;
      if (rawCharacterId !== undefined && rawCharacterId !== null) {
        if (typeof rawCharacterId !== 'string' || rawCharacterId.length === 0) fail('Personagem inválido.');
        characterId = rawCharacterId;
      }
      return db.transaction((tx): { item: InventoryItemView } | Failure => {
        if (characterId) {
          const owned = ownCharacter(tx, campaignId, characterId, user.id);
          if (isFailure(owned)) return owned;
        }
        if (itemCount(tx, campaignId) >= INVENTORY_LIMITS.itemsPerCampaign) return itemLimitFailure();
        const id = randomUUID();
        const at = new Date();
        tx.insert(groupItems)
          .values({ id, campaignId, characterId, ...parsed.item, createdAt: at, updatedAt: at })
          .run();
        return { item: toItemView(findItem(tx, campaignId, id)!) };
      });
    });
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    if (isFailure(result)) return c.json({ error: result.error }, result.status);
    hub.publishInventoryChanged(campaignId);
    return c.json({ item: result.item }, 201);
  });

  routes.patch('/items/:itemId', async (c) => {
    const { db, hub } = c.var.deps;
    const { campaignId, user } = c.var;
    const itemId = c.req.param('itemId');
    const body = await c.req.json().catch(() => null);
    const result = await withInput(() =>
      db.transaction((tx): { item: InventoryItemView } | Failure => {
        const current = findItem(tx, campaignId, itemId);
        if (!current) return failure(404, 'Item não encontrado.');
        const refused = characterItemFailure(tx, campaignId, current, user.id, 'Apenas o dono do personagem pode editar os itens da ficha.');
        if (refused) return refused;
        const parsed = parseInventoryItemPatch(body);
        if ('errors' in parsed) fail(Object.values(parsed.errors)[0] ?? 'Item inválido.');
        if (Object.keys(parsed.patch).length === 0) fail('Nada para atualizar.');
        if (parsed.quantityFrom !== undefined && parsed.quantityFrom !== current.quantity) {
          return failure(409, 'A quantidade do item mudou enquanto você editava. Confira e tente de novo.');
        }
        tx.update(groupItems)
          .set({ ...parsed.patch, updatedAt: new Date() })
          .where(and(eq(groupItems.id, itemId), eq(groupItems.campaignId, campaignId)))
          .run();
        return { item: toItemView(findItem(tx, campaignId, itemId)!) };
      }),
    );
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    if (isFailure(result)) return c.json({ error: result.error }, result.status);
    hub.publishInventoryChanged(campaignId);
    return c.json({ item: result.item });
  });

  routes.delete('/items/:itemId', (c) => {
    const { db, hub } = c.var.deps;
    const { campaignId, user } = c.var;
    const itemId = c.req.param('itemId');
    const result = db.transaction((tx): true | Failure => {
      const current = findItem(tx, campaignId, itemId);
      if (!current) return failure(404, 'Item não encontrado.');
      const refused = characterItemFailure(tx, campaignId, current, user.id, 'Apenas o dono do personagem pode remover os itens da ficha.');
      if (refused) return refused;
      tx.delete(groupItems)
        .where(and(eq(groupItems.id, itemId), eq(groupItems.campaignId, campaignId)))
        .run();
      return true;
    });
    if (isFailure(result)) return c.json({ error: result.error }, result.status);
    hub.publishInventoryChanged(campaignId);
    return c.body(null, 204);
  });

  routes.post('/coins', async (c) => {
    const { db, hub } = c.var.deps;
    const { campaignId } = c.var;
    const body = await c.req.json().catch(() => null);
    const result = await withInput(() => {
      const parsed = parseCoinDelta(recordOf(body).delta);
      if ('error' in parsed) fail(parsed.error);
      return db.transaction((tx): { inventory: InventoryView } | Failure => {
        const applied = applyCoinDelta(campaignCoins(tx, campaignId), parsed.delta);
        if ('error' in applied) return failure(409, coinChangeMessage(applied.error));
        tx.update(campaigns).set({ coins: applied.coins }).where(eq(campaigns.id, campaignId)).run();
        return { inventory: loadInventory(tx, campaignId) };
      });
    });
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    if (isFailure(result)) return c.json({ error: result.error }, result.status);
    hub.publishInventoryChanged(campaignId);
    return c.json({ inventory: result.inventory });
  });

  routes.post('/transfer', async (c) => {
    const { db, hub } = c.var.deps;
    const { campaignId, user } = c.var;
    const body = await c.req.json().catch(() => null);
    const result = await withInput(() => {
      const parsed = parseInventoryTransfer(body);
      if ('error' in parsed) fail(parsed.error);
      const transfer = parsed.transfer;
      return db.transaction((tx): { inventory: InventoryView } | Failure => {
        if (transfer.kind === 'coins') {
          const owned = ownCharacter(tx, campaignId, transfer.characterId, user.id);
          if (isFailure(owned)) return owned;
          const chestDelta = transfer.direction === 'toCharacter' ? negateCoins(transfer.coins) : transfer.coins;
          const characterDelta = transfer.direction === 'toCharacter' ? transfer.coins : negateCoins(transfer.coins);
          const nextChest = applyCoinDelta(campaignCoins(tx, campaignId), chestDelta);
          if ('error' in nextChest) return failure(409, coinChangeMessage(nextChest.error));
          const nextCharacter = applyCoinDelta(normalizeCoins(owned.character.coins), characterDelta);
          if ('error' in nextCharacter) return failure(409, coinChangeMessage(nextCharacter.error));
          tx.update(campaigns).set({ coins: nextChest.coins }).where(eq(campaigns.id, campaignId)).run();
          tx.update(characters)
            .set({ coins: nextCharacter.coins, updatedAt: new Date() })
            .where(and(eq(characters.id, owned.character.id), eq(characters.campaignId, campaignId)))
            .run();
          return { inventory: loadInventory(tx, campaignId) };
        }

        const current = findItem(tx, campaignId, transfer.itemId);
        if (!current) return failure(404, 'Item não encontrado.');

        if (transfer.direction === 'toCharacter') {
          if (current.characterId !== null) return failure(409, 'O item não está mais no baú.');
          const owned = ownCharacter(tx, campaignId, transfer.characterId, user.id);
          if (isFailure(owned)) return owned;
          const quantity = moveItemQuantity(current.quantity, transfer.quantity);
          if ('error' in quantity) {
            return failure(409, quantity.error === 'insufficient' ? 'Quantidade insuficiente no baú.' : 'Quantidade inválida.');
          }
          const at = new Date();
          if (quantity.remaining > 0) {
            if (itemCount(tx, campaignId) >= INVENTORY_LIMITS.itemsPerCampaign) return itemLimitFailure();
            tx.update(groupItems)
              .set({ quantity: quantity.remaining, updatedAt: at })
              .where(eq(groupItems.id, current.id))
              .run();
            tx.insert(groupItems)
              .values({
                id: randomUUID(),
                campaignId,
                characterId: transfer.characterId,
                name: current.name,
                quantity: transfer.quantity,
                note: current.note,
                createdAt: at,
                updatedAt: at,
              })
              .run();
          } else {
            tx.update(groupItems)
              .set({ characterId: transfer.characterId, updatedAt: at })
              .where(eq(groupItems.id, current.id))
              .run();
          }
          return { inventory: loadInventory(tx, campaignId) };
        }

        if (current.characterId === null) return failure(409, 'O item já está no baú.');
        const character = findCharacter(tx, campaignId, current.characterId);
        if (!character || character.ownerId !== user.id) {
          return failure(403, 'Apenas o dono do personagem pode mover itens ou moedas de/para a ficha.');
        }
        const quantity = moveItemQuantity(current.quantity, transfer.quantity);
        if ('error' in quantity) {
          return failure(409, quantity.error === 'insufficient' ? 'Quantidade insuficiente na ficha.' : 'Quantidade inválida.');
        }
        const at = new Date();
        if (quantity.remaining > 0) {
          if (itemCount(tx, campaignId) >= INVENTORY_LIMITS.itemsPerCampaign) return itemLimitFailure();
          tx.update(groupItems)
            .set({ quantity: quantity.remaining, updatedAt: at })
            .where(eq(groupItems.id, current.id))
            .run();
          tx.insert(groupItems)
            .values({
              id: randomUUID(),
              campaignId,
              characterId: null,
              name: current.name,
              quantity: transfer.quantity,
              note: current.note,
              createdAt: at,
              updatedAt: at,
            })
            .run();
        } else {
          tx.update(groupItems)
            .set({ characterId: null, updatedAt: at })
            .where(eq(groupItems.id, current.id))
            .run();
        }
        return { inventory: loadInventory(tx, campaignId) };
      });
    });
    if (isInputError(result)) return c.json({ error: result.inputError }, 422);
    if (isFailure(result)) return c.json({ error: result.error }, result.status);
    hub.publishInventoryChanged(campaignId);
    return c.json({ inventory: result.inventory });
  });

  return routes;
}
