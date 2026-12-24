import { useState } from 'react';
import { CHARACTER_LIMITS, COINS, coinDeltaBetween, type CoinDelta, type Coins } from '@quest-fast/shared';
import { COIN_LABELS } from '../lib/sheet-labels';
import { Button } from './Button';
import { Input } from './ui/input';

const coinGrid = 'm-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,88px),1fr))] gap-2';
const coinCell = 'grid min-w-0 justify-items-center gap-1 rounded-control border border-border bg-background p-2 text-center';
const coinLabel = 'font-mono text-small font-semibold text-text-secondary';

function toDraft(coins: Coins) {
  return Object.fromEntries(COINS.map((coin) => [coin, String(coins[coin])])) as Record<keyof Coins, string>;
}

function parseDraft(draft: Record<keyof Coins, string>) {
  return Object.fromEntries(COINS.map((coin) => [coin, draft[coin].trim() === '' ? Number.NaN : Number(draft[coin])])) as Coins;
}

/**
 * The five coins of the official sheet. The owner edits a draft and saves it
 * as a delta over the balance the edit started from, so coins that arrive
 * meanwhile neither erase the draft nor are undone by it.
 */
export function CoinPurse({ coins, editable = false, pending = false, onSave }: {
  coins: Coins;
  editable?: boolean;
  pending?: boolean;
  onSave?: (delta: CoinDelta, onSaved: () => void) => void;
}) {
  const [editing, setEditing] = useState<{ base: Coins; draft: Record<keyof Coins, string> } | null>(null);
  const base = editing?.base ?? coins;
  const draft = editing?.draft ?? toDraft(coins);
  const parsed = parseDraft(draft);
  const valid = COINS.every((coin) => Number.isInteger(parsed[coin]) && parsed[coin] >= 0 && parsed[coin] <= CHARACTER_LIMITS.coins);
  const dirty = COINS.some((coin) => parsed[coin] !== base[coin]);
  const moved = editing !== null && COINS.some((coin) => coins[coin] !== base[coin]);
  const change = (coin: keyof Coins, value: string) => setEditing({ base, draft: { ...draft, [coin]: value } });
  // The same amounts ("012" over 12 too) are no edit, so the balance shows again.
  // Only on leaving the field: while typing, "15" goes through 1.
  const leave = () => {
    if (!dirty) setEditing(null);
  };

  if (!editable) {
    return (
      <dl className={coinGrid}>
        {COINS.map((coin) => (
          <div key={coin} className={coinCell}>
            <dt className={coinLabel}>
              <abbr title={COIN_LABELS[coin].name} className="no-underline">{COIN_LABELS[coin].short}</abbr>
            </dt>
            <dd className="m-0 font-mono font-semibold whitespace-nowrap tabular-nums">{coins[coin].toLocaleString('pt-BR')}</dd>
          </div>
        ))}
      </dl>
    );
  }

  return (
    <div className="grid gap-2">
      <div className={coinGrid} role="group" aria-label="Moedas">
        {COINS.map((coin) => (
          <div key={coin} className={coinCell}>
            <label className="grid w-full justify-items-center gap-1">
              <span aria-hidden="true" className={coinLabel}>{COIN_LABELS[coin].short}</span>
              <Input className="px-1 text-center" type="number" min={0} max={CHARACTER_LIMITS.coins} inputMode="numeric"
                aria-label={COIN_LABELS[coin].name} value={draft[coin]} disabled={pending}
                aria-invalid={!(Number.isInteger(parsed[coin]) && parsed[coin] >= 0) || undefined}
                onChange={(event) => change(coin, event.target.value)} onBlur={leave} />
            </label>
          </div>
        ))}
      </div>
      {moved && (
        <p role="status" className="m-0 text-small text-text-secondary">
          O saldo mudou enquanto você editava. Ao salvar, só a sua diferença entra no saldo atual.
        </p>
      )}
      {dirty && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={pending} onClick={() => setEditing(null)}>Desfazer</Button>
          <Button variant="secondary" loading={pending} disabled={!valid} onClick={() => onSave?.(coinDeltaBetween(base, parsed), () => setEditing(null))}>
            Salvar moedas
          </Button>
        </div>
      )}
    </div>
  );
}
