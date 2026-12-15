import {
  CHARACTER_LIMITS,
  COINS,
  REWARD_REQUEST_CONFLICT,
  applyXpGain,
  parseRewardDistribution,
  type Coin,
  type Coins,
  type RewardDistributionRequest,
} from '@quest-fast/shared';
import { ApiError } from './api';
import { newRowId } from './form-attacks';

export const REWARD_CONFLICT_NOTICE = `${REWARD_REQUEST_CONFLICT} A distribuição anterior pode ter sido aplicada; confira o feed antes de tentar de novo.`;

export function isRewardRequestConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.message === REWARD_REQUEST_CONFLICT;
}

export type RewardMode = 'xp' | 'milestone' | 'treasure';
export type DraftItem = { rowId: string; name: string; quantity: string; note: string; characterId: string };
export type RewardRecipient = {
  id: string;
  name: string;
  ownerName: string;
  level: number;
  experience: number;
  pendingMilestones: number;
};

export function newRewardRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function emptyCoinDraft(): Record<Coin, string> {
  return Object.fromEntries(COINS.map((coin) => [coin, ''])) as Record<Coin, string>;
}

export function newDraftItem(characterId: string): DraftItem {
  return { rowId: newRowId(), name: '', quantity: '1', note: '', characterId };
}

export function parseCoinsDraft(draft: Record<Coin, string>): { coins: Partial<Coins> | null } | { error: string } {
  const coins: Partial<Coins> = {};
  let any = false;
  for (const coin of COINS) {
    const value = draft[coin].trim() === '' ? 0 : Number(draft[coin]);
    if (!Number.isInteger(value) || value < 0 || value > CHARACTER_LIMITS.coins) {
      return { error: `As moedas devem ser números inteiros entre 0 e ${CHARACTER_LIMITS.coins.toLocaleString('pt-BR')}.` };
    }
    if (value > 0) {
      coins[coin] = value;
      any = true;
    }
  }
  return { coins: any ? coins : null };
}

export function toggleRewardRecipient(
  selectedIds: string[],
  items: DraftItem[],
  id: string,
  checked: boolean,
): { selectedIds: string[]; items: DraftItem[] } {
  const nextIds = checked ? [...selectedIds, id] : selectedIds.filter((current) => current !== id);
  const fallback = nextIds[0] ?? '';
  const nextItems = items.map((item) => {
    if (checked) return item.characterId ? item : { ...item, characterId: fallback };
    return item.characterId === id ? { ...item, characterId: fallback } : item;
  });
  return { selectedIds: nextIds, items: nextItems };
}

export function buildRewardDraft(input: {
  requestId: string;
  characterIds: string[];
  mode: RewardMode;
  xp: string;
  milestone: string;
  coinDraft: Record<Coin, string>;
  items: DraftItem[];
}): { distribution: RewardDistributionRequest } | { error: string } {
  const parsedCoins = parseCoinsDraft(input.coinDraft);
  if ('error' in parsedCoins) return parsedCoins;
  const raw: Record<string, unknown> = {
    requestId: input.requestId,
    characterIds: input.characterIds,
  };
  if (input.mode === 'xp') raw.reward = { kind: 'xp', xp: input.xp.trim() === '' ? Number.NaN : Number(input.xp) };
  if (input.mode === 'milestone') raw.reward = { kind: 'milestone', milestone: input.milestone };
  if (parsedCoins.coins) raw.coins = parsedCoins.coins;
  if (input.items.length > 0) {
    raw.items = input.items.map((item) => ({
      name: item.name,
      quantity: item.quantity.trim() === '' ? Number.NaN : Number(item.quantity),
      note: item.note,
      characterId: item.characterId,
    }));
  }
  return parseRewardDistribution(raw);
}

export function isPreviewConfirmable(
  request: RewardDistributionRequest | null,
  characterById: Map<string, RewardRecipient>,
): boolean {
  if (!request) return false;
  return request.characterIds.every((id) => {
    const recipient = characterById.get(id);
    if (!recipient) return false;
    if (request.reward?.kind === 'xp') {
      return 'experience' in applyXpGain(recipient.experience, request.reward.xp);
    }
    return true;
  });
}
