import { CHARACTER_LIMITS, COINS, type Coin, type Coins } from './sheet.ts';

export const INVENTORY_LIMITS = {
  name: 80,
  note: 200,
  quantity: { min: 1, max: 9999 },
  itemsPerCampaign: 500,
} as const;

export type InventoryItemView = {
  id: string;
  characterId: string | null;
  name: string;
  quantity: number;
  note: string;
};

export type InventoryView = { coins: Coins; items: InventoryItemView[] };

export type InventoryItemFields = { name: string; quantity: number; note: string };
export type InventoryItemFieldErrors = Partial<Record<keyof InventoryItemFields, string>>;

export type CoinDelta = Partial<Record<Coin, number>>;
export type CoinChangeFailure = { coin: Coin; reason: 'invalid' | 'insufficient' | 'overflow' };

export type InventoryTransferInput =
  | { kind: 'item'; itemId: string; quantity: number; direction: 'toCharacter'; characterId: string }
  | { kind: 'item'; itemId: string; quantity: number; direction: 'toChest' }
  | { kind: 'coins'; direction: 'toCharacter' | 'toChest'; characterId: string; coins: Partial<Coins> };

const COIN_NAMES: Record<Coin, string> = {
  cp: 'cobre (PC)',
  sp: 'prata (PP)',
  ep: 'electro (PE)',
  gp: 'ouro (PO)',
  pp: 'platina (PL)',
};

function recordOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function parseItemName(value: unknown): { name: string } | { error: string } {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length === 0) return { error: 'Informe o nome do item.' };
  if (name.length > INVENTORY_LIMITS.name) return { error: `O nome deve ter até ${INVENTORY_LIMITS.name} caracteres.` };
  return { name };
}

function parseItemQuantity(value: unknown): { quantity: number } | { error: string } {
  const { min, max } = INVENTORY_LIMITS.quantity;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return { error: `A quantidade deve ser um número inteiro entre ${min} e ${max}.` };
  }
  return { quantity: value };
}

function parseItemNote(value: unknown): { note: string } | { error: string } {
  if (typeof value !== 'string') return { error: 'Nota inválida.' };
  const note = value.trim();
  if (note.length > INVENTORY_LIMITS.note) return { error: `A nota deve ter até ${INVENTORY_LIMITS.note} caracteres.` };
  return { note };
}

export function parseInventoryItem(raw: unknown): { item: InventoryItemFields } | { errors: InventoryItemFieldErrors } {
  const source = recordOf(raw);
  const errors: InventoryItemFieldErrors = {};
  const name = parseItemName(source.name);
  if ('error' in name) errors.name = name.error;
  const quantity = parseItemQuantity(source.quantity);
  if ('error' in quantity) errors.quantity = quantity.error;
  const note = source.note === undefined ? { note: '' } : parseItemNote(source.note);
  if ('error' in note) errors.note = note.error;
  if (Object.keys(errors).length > 0 || 'error' in name || 'error' in quantity || 'error' in note) return { errors };
  return { item: { name: name.name, quantity: quantity.quantity, note: note.note } };
}

/** A new quantity needs `quantityFrom`, the one the editor saw, which the server compares with the stored one. */
export function parseInventoryItemPatch(raw: unknown):
  | { patch: Partial<InventoryItemFields>; quantityFrom?: number }
  | { errors: InventoryItemFieldErrors } {
  const source = recordOf(raw);
  const errors: InventoryItemFieldErrors = {};
  const patch: Partial<InventoryItemFields> = {};
  let quantityFrom: number | undefined;
  if (source.name !== undefined) {
    const name = parseItemName(source.name);
    if ('error' in name) errors.name = name.error;
    else patch.name = name.name;
  }
  if (source.quantity !== undefined) {
    const quantity = parseItemQuantity(source.quantity);
    if ('error' in quantity) errors.quantity = quantity.error;
    else patch.quantity = quantity.quantity;
  }
  if (source.quantity !== undefined || source.quantityFrom !== undefined) {
    const seen = parseItemQuantity(source.quantityFrom);
    if ('error' in seen) errors.quantity ??= 'Para mudar a quantidade, informe também a quantidade anterior.';
    else quantityFrom = seen.quantity;
  }
  if (source.note !== undefined) {
    const note = parseItemNote(source.note);
    if ('error' in note) errors.note = note.error;
    else patch.note = note.note;
  }
  if (Object.keys(errors).length > 0) return { errors };
  return quantityFrom === undefined ? { patch } : { patch, quantityFrom };
}

export function coinDeltaBetween(from: Coins, to: Coins): CoinDelta {
  const delta: CoinDelta = {};
  for (const coin of COINS) {
    const change = to[coin] - from[coin];
    if (change !== 0) delta[coin] = change;
  }
  return delta;
}

export function negateCoins(coins: Partial<Coins>): CoinDelta {
  const delta: CoinDelta = {};
  for (const coin of COINS) {
    const value = coins[coin];
    if (value !== undefined && value !== 0) delta[coin] = -value;
  }
  return delta;
}

function parseCoinChanges(raw: unknown, signed: boolean): { delta: CoinDelta } | { error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'Moedas inválidas.' };
  const source = raw as Record<string, unknown>;
  const delta: CoinDelta = {};
  let any = false;
  for (const coin of COINS) {
    const value = source[coin];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      return { error: signed ? 'A mudança de moedas deve ser um número inteiro.' : 'As moedas devem ser números inteiros.' };
    }
    if (value < (signed ? -CHARACTER_LIMITS.coins : 0) || value > CHARACTER_LIMITS.coins) {
      return {
        error: signed
          ? `A mudança de moedas deve estar entre -${CHARACTER_LIMITS.coins} e ${CHARACTER_LIMITS.coins}.`
          : `As moedas devem estar entre 0 e ${CHARACTER_LIMITS.coins}.`,
      };
    }
    if (value !== 0) {
      delta[coin] = value;
      any = true;
    }
  }
  if (!any) return { error: 'Informe um valor de moedas.' };
  return { delta };
}

export function parseCoinDelta(raw: unknown): { delta: CoinDelta } | { error: string } {
  return parseCoinChanges(raw, true);
}

export function parseCoinAmounts(raw: unknown): { coins: Partial<Coins> } | { error: string } {
  const parsed = parseCoinChanges(raw, false);
  if ('error' in parsed) return parsed;
  return { coins: parsed.delta };
}

export function applyCoinDelta(current: Coins, delta: CoinDelta): { coins: Coins } | { error: CoinChangeFailure } {
  const next = { ...current };
  for (const coin of COINS) {
    const change = delta[coin];
    if (change === undefined) continue;
    if (!Number.isInteger(change)) return { error: { coin, reason: 'invalid' } };
    const value = current[coin] + change;
    if (value < 0) return { error: { coin, reason: 'insufficient' } };
    if (value > CHARACTER_LIMITS.coins) return { error: { coin, reason: 'overflow' } };
    next[coin] = value;
  }
  return { coins: next };
}

export function coinChangeMessage(error: CoinChangeFailure): string {
  if (error.reason === 'invalid') return 'Mudança de moedas inválida.';
  if (error.reason === 'insufficient') return `Saldo insuficiente de ${COIN_NAMES[error.coin]}.`;
  return `O limite de ${CHARACTER_LIMITS.coins.toLocaleString('pt-BR')} moedas de ${COIN_NAMES[error.coin]} foi atingido.`;
}

export function moveItemQuantity(quantity: number, amount: number): { remaining: number } | { error: 'invalid' | 'insufficient' } {
  if (!Number.isInteger(amount) || amount < INVENTORY_LIMITS.quantity.min || amount > INVENTORY_LIMITS.quantity.max) {
    return { error: 'invalid' };
  }
  if (amount > quantity) return { error: 'insufficient' };
  return { remaining: quantity - amount };
}

export function parseInventoryTransfer(raw: unknown): { transfer: InventoryTransferInput } | { error: string } {
  const source = recordOf(raw);
  if (source.kind === 'item') {
    if (typeof source.itemId !== 'string' || source.itemId.length === 0) return { error: 'Item inválido.' };
    const parsedQuantity = parseItemQuantity(source.quantity);
    if ('error' in parsedQuantity) return { error: parsedQuantity.error };
    if (source.direction === 'toChest') {
      return { transfer: { kind: 'item', itemId: source.itemId, quantity: parsedQuantity.quantity, direction: 'toChest' } };
    }
    if (source.direction === 'toCharacter') {
      if (typeof source.characterId !== 'string' || source.characterId.length === 0) return { error: 'Personagem inválido.' };
      return {
        transfer: {
          kind: 'item',
          itemId: source.itemId,
          quantity: parsedQuantity.quantity,
          direction: 'toCharacter',
          characterId: source.characterId,
        },
      };
    }
    return { error: 'Direção inválida.' };
  }
  if (source.kind === 'coins') {
    const direction = source.direction;
    if (direction !== 'toCharacter' && direction !== 'toChest') return { error: 'Direção inválida.' };
    if (typeof source.characterId !== 'string' || source.characterId.length === 0) return { error: 'Personagem inválido.' };
    const coins = parseCoinAmounts(source.coins);
    if ('error' in coins) return { error: coins.error };
    return { transfer: { kind: 'coins', direction, characterId: source.characterId, coins: coins.coins } };
  }
  return { error: 'Movimentação inválida.' };
}
