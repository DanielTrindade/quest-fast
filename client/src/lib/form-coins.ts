import { COINS, type Coin, type Coins } from '@quest-fast/shared';
import { numberValue } from './form-attacks';

export function formCoins(values: Record<Coin, string>, stored: Coins | null): Coins | undefined {
  const parsed = Object.fromEntries(COINS.map((coin) => [coin, numberValue(values[coin])])) as Coins;
  if (stored && COINS.every((coin) => parsed[coin] === stored[coin])) return undefined;
  return parsed;
}
