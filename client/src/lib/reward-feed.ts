import { CHARACTER_LIMITS, COINS, type Coins, type RewardDistributedPayload } from '@quest-fast/shared';
import { COIN_LABELS } from './sheet-labels';

export function coinsText(coins: Partial<Coins>): string {
  return COINS
    .filter((coin) => (coins[coin] ?? 0) > 0)
    .map((coin) => `${(coins[coin] as number).toLocaleString('pt-BR')} ${COIN_LABELS[coin].short}`)
    .join(', ');
}

function namesText(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

export function rewardEventLines(payload: RewardDistributedPayload, userName: string): string[] {
  const lines: string[] = [];
  const who = namesText(payload.characters.map((character) => character.name));
  if (payload.reward?.kind === 'xp') {
    lines.push(`${userName} distribuiu ${payload.reward.xp.toLocaleString('pt-BR')} XP para ${who}.`);
    if (payload.xpCapped?.length) {
      lines.push(`No teto de ${CHARACTER_LIMITS.experience.max.toLocaleString('pt-BR')} XP: ${namesText(payload.xpCapped.map((character) => character.name))}.`);
    }
  }
  if (payload.reward?.kind === 'milestone') {
    lines.push(`${userName} registrou o marco “${payload.reward.milestone}” para ${who}.`);
  }
  if (payload.coins) {
    const { total, share, remainder } = payload.coins;
    const shareText = coinsText(share);
    const remainderText = coinsText(remainder);
    const split = shareText ? `${shareText} para cada personagem` : 'nada dividido entre os personagens';
    const rest = remainderText ? `sobra de ${remainderText} para o baú do grupo` : 'sem sobra';
    lines.push(`Moedas: ${coinsText(total)} no total; ${split}; ${rest}.`);
  }
  for (const item of payload.items) {
    const note = item.note ? ` (${item.note})` : '';
    lines.push(`Item: ${item.name} ×${item.quantity} para ${item.characterName}${note}.`);
  }
  return lines;
}
