import { useId, useState } from 'react';
import {
  CHARACTER_LIMITS,
  COINS,
  type Coin,
  type Coins,
  type InventoryItemView,
} from '@quest-fast/shared';
import { COIN_LABELS } from '../lib/sheet-labels';
import { sheetEmpty } from './layout-styles';
import { Button } from './Button';
import { CoinPurse } from './CoinPurse';
import { Input } from './ui/input';

const list = 'm-0 grid list-none gap-2 p-0 *:min-w-0';
const itemCard = 'grid min-w-0 gap-2 rounded-panel border border-border bg-card p-3';
const itemHead = 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1';
const note = 'm-0 text-small text-text-secondary [overflow-wrap:anywhere]';
const subheading = 'm-0 text-small font-semibold text-text-secondary';
const coinGrid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,88px),1fr))] gap-2';
const coinCell = 'grid min-w-0 justify-items-center gap-1 rounded-control border border-border bg-background p-2 text-center';
const coinLabel = 'font-mono text-small font-semibold text-text-secondary';

function emptyAmounts(): Record<Coin, string> {
  return Object.fromEntries(COINS.map((coin) => [coin, ''])) as Record<Coin, string>;
}

function MoveItemRow({
  item,
  actionLabel,
  pending,
  editable,
  onMove,
}: {
  item: InventoryItemView;
  actionLabel: string;
  pending: boolean;
  editable: boolean;
  onMove?: (itemId: string, quantity: number, onSaved: () => void) => void;
}) {
  // Null until something is typed: the whole lot, whatever its size becomes.
  const [draft, setDraft] = useState<string | null>(null);
  const quantity = draft ?? String(item.quantity);
  const parsed = quantity.trim() === '' ? Number.NaN : Number(quantity);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= item.quantity;
  const errorId = useId();
  const short = parsed > item.quantity;
  return (
    <li className={itemCard}>
      <div className={itemHead}>
        <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{item.name}</span>
        <span className="font-mono text-small text-text-secondary tabular-nums">×{item.quantity}</span>
      </div>
      {item.note && <p className={note}>{item.note}</p>}
      {editable && onMove && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) onMove(item.id, parsed, () => setDraft(null));
          }}
        >
          <label className="grid gap-1 text-small text-text-secondary">
            Quantidade
            <Input
              className="w-28"
              type="number"
              min={1}
              max={item.quantity}
              inputMode="numeric"
              aria-label={`Quantidade de ${item.name} para ${actionLabel.toLowerCase()}`}
              aria-invalid={!valid || undefined}
              aria-describedby={short ? errorId : undefined}
              value={quantity}
              disabled={pending}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <Button variant="secondary" type="submit" loading={pending} disabled={!valid}>
            {actionLabel}
          </Button>
          {short && <p id={errorId} className="m-0 basis-full text-small text-danger-text">Restam {item.quantity}.</p>}
        </form>
      )}
    </li>
  );
}

function CoinTransferForm({
  pending,
  onTransfer,
}: {
  pending: boolean;
  onTransfer: (direction: 'toCharacter' | 'toChest', coins: Partial<Coins>, onSaved: () => void) => void;
}) {
  const [amounts, setAmounts] = useState(emptyAmounts);
  const parsed = Object.fromEntries(
    COINS.map((coin) => [coin, amounts[coin].trim() === '' ? 0 : Number(amounts[coin])]),
  ) as Coins;
  const ranges = COINS.every(
    (coin) => Number.isInteger(parsed[coin]) && parsed[coin] >= 0 && parsed[coin] <= CHARACTER_LIMITS.coins,
  );
  const hasValue = COINS.some((coin) => parsed[coin] > 0);
  const valid = ranges && hasValue;
  const typed = COINS.some((coin) => amounts[coin].trim() !== '');
  const move = (direction: 'toCharacter' | 'toChest') => {
    if (!valid) return;
    const coins = Object.fromEntries(
      COINS.filter((coin) => parsed[coin] > 0).map((coin) => [coin, parsed[coin]]),
    ) as Partial<Coins>;
    onTransfer(direction, coins, () => setAmounts(emptyAmounts()));
  };
  return (
    <div className="grid min-w-0 gap-2">
      <p className="m-0 text-small text-text-secondary">
        Informe quanto mover. Use os botões para levar do baú à ficha ou guardar da ficha no baú.
      </p>
      <div className={coinGrid} role="group" aria-label="Moedas a mover">
        {COINS.map((coin) => (
          <label key={coin} className={coinCell}>
            <span aria-hidden="true" className={coinLabel}>{COIN_LABELS[coin].short}</span>
            <Input
              className="px-1 text-center"
              type="number"
              min={0}
              max={CHARACTER_LIMITS.coins}
              inputMode="numeric"
              aria-label={`${COIN_LABELS[coin].name} a mover`}
              value={amounts[coin]}
              disabled={pending}
              onChange={(event) => setAmounts((current) => ({ ...current, [coin]: event.target.value }))}
            />
          </label>
        ))}
      </div>
      {typed && !ranges && (
        <p role="alert" className="m-0 text-small text-danger-text">
          As moedas devem ser números inteiros entre 0 e {CHARACTER_LIMITS.coins.toLocaleString('pt-BR')}.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" type="button" disabled={!valid || pending} onClick={() => move('toCharacter')}>
          Levar para a ficha
        </Button>
        <Button variant="ghost" type="button" disabled={!valid || pending} onClick={() => move('toChest')}>
          Guardar no baú
        </Button>
      </div>
    </div>
  );
}

/** The sheet's identified items and its moves to and from the group chest, beside the free-text equipment. */
export function SheetInventory({
  characterName,
  characterId,
  items,
  chestCoins,
  editable = false,
  pending = false,
  error = null,
  onMoveItem,
  onTransferCoins,
}: {
  characterName: string;
  characterId: string;
  items: InventoryItemView[];
  chestCoins: Coins;
  editable?: boolean;
  pending?: boolean;
  error?: string | null;
  onMoveItem?: (itemId: string, quantity: number, direction: 'toCharacter' | 'toChest', onSaved: () => void) => void;
  onTransferCoins?: (direction: 'toCharacter' | 'toChest', coins: Partial<Coins>, onSaved: () => void) => void;
}) {
  const headingId = useId();
  const sheetItems = items.filter((item) => item.characterId === characterId);
  const chestItems = items.filter((item) => item.characterId === null);
  if (!editable && sheetItems.length === 0) return null;

  return (
    <section aria-labelledby={headingId} className="grid min-w-0 gap-3">
      <h3 id={headingId} className="mt-2 font-display text-h2 font-semibold">Inventário do grupo</h3>
      {error && <p role="alert" className="m-0 text-small text-danger-text">{error}</p>}
      <div className="grid min-w-0 gap-2">
        <p className={subheading}>Itens na ficha</p>
        {sheetItems.length > 0 ? (
          <ul className={list} aria-label={`Itens de ${characterName}`}>
            {sheetItems.map((item) => (
              <MoveItemRow
                key={item.id}
                item={item}
                actionLabel="Mover para o baú"
                pending={pending}
                editable={editable}
                onMove={onMoveItem && ((itemId, quantity, onSaved) => onMoveItem(itemId, quantity, 'toChest', onSaved))}
              />
            ))}
          </ul>
        ) : (
          <p className={sheetEmpty}>Nenhum item identificado na ficha.</p>
        )}
      </div>
      {editable && (
        <>
          <div className="grid min-w-0 gap-2">
            <p className={subheading}>Itens no baú do grupo</p>
            {chestItems.length > 0 ? (
              <ul className={list} aria-label="Itens no baú do grupo">
                {chestItems.map((item) => (
                  <MoveItemRow
                    key={item.id}
                    item={item}
                    actionLabel="Pegar para a ficha"
                    pending={pending}
                    editable={editable}
                    onMove={onMoveItem && ((itemId, quantity, onSaved) => onMoveItem(itemId, quantity, 'toCharacter', onSaved))}
                  />
                ))}
              </ul>
            ) : (
              <p className={sheetEmpty}>O baú do grupo está vazio.</p>
            )}
          </div>
          <div className="grid min-w-0 gap-3 rounded-panel border border-border bg-card p-3">
            <p className={subheading}>Moedas no baú do grupo</p>
            <CoinPurse coins={chestCoins} />
            {onTransferCoins && <CoinTransferForm pending={pending} onTransfer={onTransferCoins} />}
          </div>
        </>
      )}
    </section>
  );
}
