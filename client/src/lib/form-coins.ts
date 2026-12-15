import { COINS, coinDeltaBetween, type Coin, type CoinDelta, type Coins } from '@quest-fast/shared';
import { numberValue } from './form-attacks';

export type FormCoins = { coins?: Coins; coinsDelta?: CoinDelta };

export function formCoins(values: Record<Coin, string>, stored: Coins | null): FormCoins {
  const parsed = Object.fromEntries(COINS.map((coin) => [coin, numberValue(values[coin])])) as Coins;
  if (!stored) return { coins: parsed };
  const delta = coinDeltaBetween(stored, parsed);
  return Object.keys(delta).length === 0 ? {} : { coinsDelta: delta };
}
