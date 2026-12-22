import { CHARACTER_LIMITS, COINS, emptyCoins, type Coins } from './sheet.ts';
import { INVENTORY_LIMITS, parseCoinAmounts, parseInventoryItem, type InventoryItemFields } from './inventory.ts';

export const XP_THRESHOLDS = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000,
  85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
] as const;

export const REWARD_LIMITS = {
  milestone: 200,
  xp: { min: 1, max: CHARACTER_LIMITS.experience.max },
  items: INVENTORY_LIMITS.itemsPerCampaign,
} as const;

export const REWARD_REQUEST_CONFLICT = 'Este pedido de recompensa já foi usado com outros dados.';

export type RewardGrant =
  | { kind: 'xp'; xp: number }
  | { kind: 'milestone'; milestone: string };

export type RewardItemInput = InventoryItemFields & { characterId: string };

export type RewardDistributionRequest = {
  requestId: string;
  characterIds: string[];
  reward?: RewardGrant;
  coins?: Partial<Coins>;
  items?: RewardItemInput[];
};

export type CoinSplit = { total: Coins; share: Coins; remainder: Coins };

export type RewardCharacterRef = { id: string; name: string };

export type RewardItemSummary = {
  name: string;
  quantity: number;
  note: string;
  characterId: string;
  characterName: string;
};

export type RewardDistributionSummary = {
  requestId: string;
  characters: RewardCharacterRef[];
  reward: RewardGrant | null;
  /** Who reached the XP cap and got less than the full amount; absent when nobody did. */
  xpCapped?: RewardCharacterRef[];
  coins: CoinSplit | null;
  items: RewardItemSummary[];
};

export type NextLevelProgress = { level: number; xp: number; reached: boolean };

export type AdvancementStatus = {
  nextLevel: NextLevelProgress | null;
  pendingMilestones: number;
  needsLevelUp: boolean;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function recordOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

export function xpForLevel(level: number): number | null {
  if (!Number.isInteger(level) || level < 1 || level > XP_THRESHOLDS.length) return null;
  return XP_THRESHOLDS[level - 1]!;
}

export function nextLevelXp(level: number): { level: number; xp: number } | null {
  if (!Number.isInteger(level) || level < 1 || level >= XP_THRESHOLDS.length) return null;
  return { level: level + 1, xp: XP_THRESHOLDS[level]! };
}

export function advancementStatus(level: number, experience: number, pendingMilestones: number): AdvancementStatus {
  const next = nextLevelXp(level);
  const nextLevel = next ? { level: next.level, xp: next.xp, reached: experience >= next.xp } : null;
  const pending = Number.isInteger(pendingMilestones) && pendingMilestones > 0 ? pendingMilestones : 0;
  return { nextLevel, pendingMilestones: pending, needsLevelUp: Boolean(nextLevel?.reached) || pending > 0 };
}

/** A gain past the cap stops at it: one character at the top never holds back the others. */
export function applyXpGain(current: number, gain: number): { experience: number; capped: boolean } | { error: 'invalid' } {
  if (
    !Number.isInteger(current) ||
    current < CHARACTER_LIMITS.experience.min ||
    current > CHARACTER_LIMITS.experience.max ||
    !Number.isInteger(gain) ||
    gain < REWARD_LIMITS.xp.min ||
    gain > REWARD_LIMITS.xp.max
  ) {
    return { error: 'invalid' };
  }
  const max = CHARACTER_LIMITS.experience.max;
  return { experience: Math.min(current + gain, max), capped: current + gain > max };
}

export function consumePendingMilestones(pending: number, fromLevel: number, toLevel: number): number {
  if (!Number.isInteger(pending) || pending <= 0) return 0;
  if (!Number.isInteger(fromLevel) || !Number.isInteger(toLevel) || toLevel <= fromLevel) return pending;
  return Math.max(0, pending - (toLevel - fromLevel));
}

export function splitCoins(total: Partial<Coins>, recipients: number): CoinSplit | { error: string } {
  if (!Number.isInteger(recipients) || recipients < 1) return { error: 'Selecione ao menos um personagem.' };
  const amounts = emptyCoins();
  const share = emptyCoins();
  const remainder = emptyCoins();
  for (const coin of COINS) {
    const amount = total[coin] ?? 0;
    if (!Number.isInteger(amount) || amount < 0 || amount > CHARACTER_LIMITS.coins) return { error: 'Moedas inválidas.' };
    amounts[coin] = amount;
    const each = Math.floor(amount / recipients);
    share[coin] = each;
    remainder[coin] = amount - each * recipients;
  }
  return { total: amounts, share, remainder };
}

function parseRewardGrant(raw: unknown): { reward: RewardGrant | null } | { error: string } {
  if (raw === undefined || raw === null) return { reward: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Recompensa inválida.' };
  const source = raw as Record<string, unknown>;
  if (source.kind === 'xp') {
    const xp = source.xp;
    if (typeof xp !== 'number' || !Number.isInteger(xp) || xp < REWARD_LIMITS.xp.min || xp > REWARD_LIMITS.xp.max) {
      return { error: `Informe um XP entre ${REWARD_LIMITS.xp.min} e ${REWARD_LIMITS.xp.max.toLocaleString('pt-BR')} para cada personagem.` };
    }
    return { reward: { kind: 'xp', xp } };
  }
  if (source.kind === 'milestone') {
    const milestone = typeof source.milestone === 'string' ? source.milestone.trim() : '';
    if (milestone.length === 0) return { error: 'Informe o marco conquistado.' };
    if (milestone.length > REWARD_LIMITS.milestone) return { error: `O marco deve ter até ${REWARD_LIMITS.milestone} caracteres.` };
    return { reward: { kind: 'milestone', milestone } };
  }
  return { error: 'Recompensa inválida.' };
}

function parseCharacterIds(raw: unknown): { characterIds: string[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'Selecione ao menos um personagem.' };
  const characterIds: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string' || entry.length === 0) return { error: 'Personagem inválido.' };
    if (seen.has(entry)) return { error: 'Cada personagem aparece uma vez só.' };
    seen.add(entry);
    characterIds.push(entry);
  }
  return { characterIds };
}

export function parseRewardDistribution(raw: unknown): { distribution: RewardDistributionRequest } | { error: string } {
  const source = recordOf(raw);
  const requestId = source.requestId;
  if (typeof requestId !== 'string' || !UUID_PATTERN.test(requestId)) {
    return { error: 'Identificador do pedido inválido.' };
  }

  const ids = parseCharacterIds(source.characterIds);
  if ('error' in ids) return ids;
  const allowed = new Set(ids.characterIds);

  const reward = parseRewardGrant(source.reward);
  if ('error' in reward) return reward;

  let coins: Partial<Coins> | null = null;
  if (source.coins !== undefined && source.coins !== null) {
    const parsed = parseCoinAmounts(source.coins);
    if ('error' in parsed) return parsed;
    coins = parsed.coins;
  }

  const items: RewardItemInput[] = [];
  if (source.items !== undefined && source.items !== null) {
    if (!Array.isArray(source.items)) return { error: 'Itens inválidos.' };
    if (source.items.length > REWARD_LIMITS.items) {
      return { error: `Limite de ${REWARD_LIMITS.items} itens por distribuição.` };
    }
    for (const rawItem of source.items) {
      const itemSource = recordOf(rawItem);
      const parsed = parseInventoryItem(itemSource);
      if ('errors' in parsed) return { error: Object.values(parsed.errors)[0] ?? 'Item inválido.' };
      const characterId = itemSource.characterId;
      if (typeof characterId !== 'string' || characterId.length === 0) return { error: 'Personagem do item inválido.' };
      if (!allowed.has(characterId)) return { error: 'Cada item deve ser atribuído a um dos personagens selecionados.' };
      items.push({ ...parsed.item, characterId });
    }
  }

  if (!reward.reward && !coins && items.length === 0) {
    return { error: 'Informe XP, marco, moedas ou itens para distribuir.' };
  }

  const distribution: RewardDistributionRequest = { requestId, characterIds: ids.characterIds };
  if (reward.reward) distribution.reward = reward.reward;
  if (coins) distribution.coins = coins;
  if (items.length > 0) distribution.items = items;
  return { distribution };
}
