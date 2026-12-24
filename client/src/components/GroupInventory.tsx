import { useId, useRef, useState } from 'react';
import {
  CHARACTER_LIMITS,
  COINS,
  INVENTORY_LIMITS,
  parseInventoryItem,
  type Coin,
  type CoinDelta,
  type Coins,
  type InventoryItemFieldErrors,
  type InventoryItemFields,
  type InventoryItemPatch,
  type InventoryItemView,
  type InventoryTransferInput,
} from '@quest-fast/shared';
import { editsStaleQuantity, itemChanges } from '../lib/inventory-edit';
import { COIN_LABELS } from '../lib/sheet-labels';
import { sheetEmpty } from './layout-styles';
import { Button } from './Button';
import { CoinPurse } from './CoinPurse';
import { Field } from './Field';
import { SelectField } from './SelectField';
import { Surface } from './Surface';
import { Input } from './ui/input';

export type GroupInventoryCharacter = {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
};

const list = 'm-0 grid list-none gap-2 p-0 *:min-w-0';
const itemCard = 'grid min-w-0 gap-2 rounded-panel border border-border bg-card p-3';
const itemHead = 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1';
const note = 'm-0 text-small text-text-secondary [overflow-wrap:anywhere]';
const coinGrid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,88px),1fr))] gap-2';
const coinCell = 'grid min-w-0 justify-items-center gap-1 rounded-control border border-border bg-background p-2 text-center';
const coinLabel = 'font-mono text-small font-semibold text-text-secondary';
const form = 'grid min-w-0 gap-3 rounded-panel border border-border bg-background p-3';
const formFields = 'flex flex-wrap items-start gap-3 [&>[data-slot=field]]:flex-[1_1_10rem] [&>[data-slot=field]:first-child]:flex-[2_1_14rem]';

function emptyAmounts(): Record<Coin, string> {
  return Object.fromEntries(COINS.map((coin) => [coin, ''])) as Record<Coin, string>;
}

function ItemRows({
  item,
  editable,
  canMove,
  pending,
  onEdit,
  onDelete,
  onToggleMove,
  moving,
}: {
  item: InventoryItemView;
  editable: boolean;
  canMove: boolean;
  pending: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onToggleMove: () => void;
  moving: boolean;
}) {
  return (
    <>
      <div className={itemHead}>
        <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{item.name}</span>
        <span className="font-mono text-small text-text-secondary tabular-nums">×{item.quantity}</span>
      </div>
      {item.note && <p className={note}>{item.note}</p>}
      {editable && (
        <div className="flex flex-wrap gap-2">
          {canMove && (
            <Button variant="secondary" type="button" disabled={pending} aria-expanded={moving} onClick={onToggleMove}>
              {item.characterId === null ? 'Mover para ficha' : 'Trazer para o baú'}
            </Button>
          )}
          <Button variant="ghost" type="button" disabled={pending} onClick={onEdit}>
            Editar
          </Button>
          <Button variant="ghost" type="button" disabled={pending} onClick={onDelete}>
            Excluir
          </Button>
        </div>
      )}
    </>
  );
}

function ItemForm({
  initial,
  formLabel,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: InventoryItemFields;
  formLabel: string;
  submitLabel: string;
  pending: boolean;
  /** `patch` is what an edit changed; `onSaved` clears a form that adds. */
  onSubmit: (item: InventoryItemFields, patch: InventoryItemPatch, onSaved: () => void) => void;
  onCancel?: () => void;
}) {
  const openedRef = useRef(initial);
  const seenRef = useRef(initial?.quantity);
  const [fields, setFields] = useState({
    name: initial?.name ?? '',
    quantity: String(initial?.quantity ?? 1),
    note: initial?.note ?? '',
  });
  const [errors, setErrors] = useState<InventoryItemFieldErrors>({});
  const submit = () => {
    const parsed = parseInventoryItem({
      name: fields.name,
      quantity: fields.quantity.trim() === '' ? Number.NaN : Number(fields.quantity),
      note: fields.note,
    });
    if ('errors' in parsed) {
      setErrors(parsed.errors);
      return;
    }
    const opened = openedRef.current;
    const seen = seenRef.current;
    if (opened && initial && seen !== undefined && editsStaleQuantity(opened, parsed.item, seen, initial.quantity)) {
      seenRef.current = initial.quantity;
      setErrors({ quantity: `Agora são ${initial.quantity} (eram ${seen}). Confira e salve de novo.` });
      return;
    }
    setErrors({});
    onSubmit(parsed.item, opened ? itemChanges(opened, parsed.item, seen) : {}, () => setFields({ name: '', quantity: '1', note: '' }));
  };
  return (
    <form
      aria-label={formLabel}
      className={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className={formFields}>
        <Field
          label="Nome"
          required
          maxLength={INVENTORY_LIMITS.name}
          readOnly={pending}
          value={fields.name}
          error={errors.name}
          onChange={(event) => {
            setFields((current) => ({ ...current, name: event.target.value }));
            setErrors((current) => ({ ...current, name: undefined }));
          }}
        />
        <Field
          label="Quantidade"
          required
          type="number"
          min={INVENTORY_LIMITS.quantity.min}
          max={INVENTORY_LIMITS.quantity.max}
          readOnly={pending}
          value={fields.quantity}
          error={errors.quantity}
          onChange={(event) => {
            setFields((current) => ({ ...current, quantity: event.target.value }));
            setErrors((current) => ({ ...current, quantity: undefined }));
          }}
        />
        <Field
          label="Nota (opcional)"
          maxLength={INVENTORY_LIMITS.note}
          readOnly={pending}
          value={fields.note}
          error={errors.note}
          onChange={(event) => {
            setFields((current) => ({ ...current, note: event.target.value }));
            setErrors((current) => ({ ...current, note: undefined }));
          }}
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" type="button" disabled={pending} onClick={onCancel}>
            Cancelar
          </Button>
        )}
        <Button type="submit" loading={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function CoinDeltaForm({
  pending,
  onAdjust,
}: {
  pending: boolean;
  onAdjust: (delta: CoinDelta, onSaved: () => void) => void;
}) {
  const [amounts, setAmounts] = useState(emptyAmounts);
  const parsed = Object.fromEntries(
    COINS.map((coin) => [coin, amounts[coin].trim() === '' ? 0 : Number(amounts[coin])]),
  ) as Coins;
  const ranges = COINS.every(
    (coin) =>
      Number.isInteger(parsed[coin]) &&
      parsed[coin] >= -CHARACTER_LIMITS.coins &&
      parsed[coin] <= CHARACTER_LIMITS.coins,
  );
  const hasChange = COINS.some((coin) => parsed[coin] !== 0);
  const valid = ranges && hasChange;
  const typed = COINS.some((coin) => amounts[coin].trim() !== '');
  const apply = () => {
    if (!valid) return;
    const delta = Object.fromEntries(
      COINS.filter((coin) => parsed[coin] !== 0).map((coin) => [coin, parsed[coin]]),
    ) as CoinDelta;
    onAdjust(delta, () => setAmounts(emptyAmounts()));
  };
  return (
    <div className="grid min-w-0 gap-2">
      <p className="m-0 text-small text-text-secondary">
        Ajuste por diferença: positivo entra no baú, negativo sai. Dois ajustes ao mesmo tempo somam.
      </p>
      <div className={coinGrid} role="group" aria-label="Mudança de moedas do baú">
        {COINS.map((coin) => (
          <label key={coin} className={coinCell}>
            <span aria-hidden="true" className={coinLabel}>{COIN_LABELS[coin].short}</span>
            <Input
              className="px-1 text-center"
              type="number"
              min={-CHARACTER_LIMITS.coins}
              max={CHARACTER_LIMITS.coins}
              inputMode="numeric"
              aria-label={`Mudança em ${COIN_LABELS[coin].name}`}
              value={amounts[coin]}
              disabled={pending}
              onChange={(event) => setAmounts((current) => ({ ...current, [coin]: event.target.value }))}
            />
          </label>
        ))}
      </div>
      {typed && !ranges && (
        <p role="alert" className="m-0 text-small text-danger-text">
          A mudança deve ser um número inteiro entre -{CHARACTER_LIMITS.coins.toLocaleString('pt-BR')} e{' '}
          {CHARACTER_LIMITS.coins.toLocaleString('pt-BR')}.
        </p>
      )}
      <div className="flex flex-wrap justify-end">
        <Button variant="secondary" type="button" loading={pending} disabled={!valid} onClick={apply}>
          Salvar mudança
        </Button>
      </div>
    </div>
  );
}

function MoveToCharacterForm({
  item,
  characters,
  pending,
  onSubmit,
  onCancel,
}: {
  item: InventoryItemView;
  characters: GroupInventoryCharacter[];
  pending: boolean;
  onSubmit: (characterId: string, quantity: number) => void;
  onCancel: () => void;
}) {
  const [characterId, setCharacterId] = useState(characters[0]?.id ?? '');
  const [quantity, setQuantity] = useState(String(item.quantity));
  const parsed = quantity.trim() === '' ? Number.NaN : Number(quantity);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= item.quantity && characterId.length > 0;
  return (
    <form
      aria-label={`Mover ${item.name} para a ficha`}
      className={form}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSubmit(characterId, parsed);
      }}
    >
      <div className="flex flex-wrap items-start gap-3 [&>[data-slot=field]]:flex-[1_1_10rem]">
        <SelectField label="Personagem" value={characterId} onChange={setCharacterId} disabled={pending}>
          {characters.map((character) => (
            <option key={character.id} value={character.id}>{character.name}</option>
          ))}
        </SelectField>
        <Field
          label="Quantidade"
          type="number"
          min={1}
          max={item.quantity}
          value={quantity}
          error={parsed > item.quantity ? `Restam ${item.quantity}.` : undefined}
          disabled={pending}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" type="button" disabled={pending} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" loading={pending} disabled={!valid}>
          Enviar para a ficha
        </Button>
      </div>
    </form>
  );
}

function ReturnToChestForm({
  item,
  pending,
  onSubmit,
  onCancel,
}: {
  item: InventoryItemView;
  pending: boolean;
  onSubmit: (quantity: number) => void;
  onCancel: () => void;
}) {
  const [quantity, setQuantity] = useState(String(item.quantity));
  const parsed = quantity.trim() === '' ? Number.NaN : Number(quantity);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= item.quantity;
  return (
    <form
      aria-label={`Trazer ${item.name} para o baú`}
      className={form}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSubmit(parsed);
      }}
    >
      <Field
        label="Quantidade"
        type="number"
        min={1}
        max={item.quantity}
        value={quantity}
        error={parsed > item.quantity ? `Restam ${item.quantity}.` : undefined}
        disabled={pending}
        onChange={(event) => setQuantity(event.target.value)}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" type="button" disabled={pending} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" loading={pending} disabled={!valid}>
          Trazer para o baú
        </Button>
      </div>
    </form>
  );
}

function CoinTransferForm({
  characters,
  pending,
  onTransfer,
}: {
  characters: GroupInventoryCharacter[];
  pending: boolean;
  onTransfer: (characterId: string, direction: 'toCharacter' | 'toChest', coins: Partial<Coins>, onSaved: () => void) => void;
}) {
  const [characterId, setCharacterId] = useState(characters[0]?.id ?? '');
  const [amounts, setAmounts] = useState(emptyAmounts);
  const parsed = Object.fromEntries(
    COINS.map((coin) => [coin, amounts[coin].trim() === '' ? 0 : Number(amounts[coin])]),
  ) as Coins;
  const ranges = COINS.every(
    (coin) => Number.isInteger(parsed[coin]) && parsed[coin] >= 0 && parsed[coin] <= CHARACTER_LIMITS.coins,
  );
  const hasValue = COINS.some((coin) => parsed[coin] > 0);
  const valid = ranges && hasValue && characterId.length > 0;
  const typed = COINS.some((coin) => amounts[coin].trim() !== '');
  const move = (direction: 'toCharacter' | 'toChest') => {
    if (!valid) return;
    const coins = Object.fromEntries(
      COINS.filter((coin) => parsed[coin] > 0).map((coin) => [coin, parsed[coin]]),
    ) as Partial<Coins>;
    onTransfer(characterId, direction, coins, () => setAmounts(emptyAmounts()));
  };
  return (
    <section aria-label="Mover moedas entre o baú e uma ficha" className={form}>
      <p className="m-0 text-small font-semibold text-text-secondary">Moedas entre o baú e uma ficha</p>
      <SelectField label="Personagem" value={characterId} onChange={setCharacterId} disabled={pending}>
        {characters.map((character) => (
          <option key={character.id} value={character.id}>{character.name}</option>
        ))}
      </SelectField>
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
        <Button variant="secondary" type="button" loading={pending} disabled={!valid} onClick={() => move('toCharacter')}>
          Enviar para a ficha
        </Button>
        <Button variant="ghost" type="button" disabled={!valid || pending} onClick={() => move('toChest')}>
          Trazer para o baú
        </Button>
      </div>
    </section>
  );
}

/**
 * The campaign's group inventory: the chest every member edits, and the items
 * and coins on each character, with transfers to and from the owner's sheets.
 * A form keeps what was typed until `onSaved`: a refused action loses nothing.
 */
export function GroupInventory({
  coins,
  items,
  characters,
  currentUserId,
  archived = false,
  pending = false,
  error = null,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
  onAdjustCoins,
  onTransfer,
}: {
  coins: Coins;
  items: InventoryItemView[];
  characters: GroupInventoryCharacter[];
  currentUserId: string;
  archived?: boolean;
  pending?: boolean;
  error?: string | null;
  onCreateItem?: (input: InventoryItemFields, onSaved: () => void) => void;
  onUpdateItem?: (itemId: string, patch: InventoryItemPatch, onSaved: () => void) => void;
  onDeleteItem?: (itemId: string) => void;
  onAdjustCoins?: (delta: CoinDelta, onSaved: () => void) => void;
  onTransfer?: (transfer: InventoryTransferInput, onSaved: () => void) => void;
}) {
  const itemsHeadingId = useId();
  const sheetsHeadingId = useId();
  const chestItems = items.filter((item) => item.characterId === null);
  const ownCharacters = characters.filter((character) => character.ownerId === currentUserId);
  const charactersWithItems = characters
    .map((character) => ({ character, items: items.filter((item) => item.characterId === character.id) }))
    .filter((entry) => entry.items.length > 0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const editable = !archived;
  const canTransfer = editable && Boolean(onTransfer);

  const itemRow = (item: InventoryItemView, own: boolean) => {
    if (editingId === item.id && editable && own) {
      return (
        <li key={item.id} className={itemCard}>
          <ItemForm
            initial={item}
            formLabel={`Editar ${item.name}`}
            submitLabel="Salvar item"
            pending={pending}
            onSubmit={(_fields, patch) => {
              if (Object.keys(patch).length === 0) setEditingId(null);
              else onUpdateItem?.(item.id, patch, () => setEditingId(null));
            }}
            onCancel={() => setEditingId(null)}
          />
        </li>
      );
    }
    return (
      <li key={item.id} className={itemCard}>
        <ItemRows
          item={item}
          editable={editable && own}
          canMove={canTransfer && own && (item.characterId !== null || ownCharacters.length > 0)}
          pending={pending}
          onEdit={() => {
            setMovingId(null);
            setEditingId(item.id);
          }}
          onDelete={() => onDeleteItem?.(item.id)}
          onToggleMove={() => setMovingId((current) => (current === item.id ? null : item.id))}
          moving={movingId === item.id}
        />
        {movingId === item.id && canTransfer && onTransfer && own && (
          item.characterId === null ? (
            ownCharacters.length > 0 && (
              <MoveToCharacterForm
                item={item}
                characters={ownCharacters}
                pending={pending}
                onSubmit={(characterId, quantity) => {
                  onTransfer({ kind: 'item', itemId: item.id, quantity, direction: 'toCharacter', characterId }, () => setMovingId(null));
                }}
                onCancel={() => setMovingId(null)}
              />
            )
          ) : (
            <ReturnToChestForm
              item={item}
              pending={pending}
              onSubmit={(quantity) => {
                onTransfer({ kind: 'item', itemId: item.id, quantity, direction: 'toChest' }, () => setMovingId(null));
              }}
              onCancel={() => setMovingId(null)}
            />
          )
        )}
      </li>
    );
  };

  return (
    <div className="@container min-w-0">
      <div className="grid min-w-0 items-start gap-6 @min-[880px]:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <Surface className="grid min-w-0 gap-4">
        <h2 className="m-0 font-display text-h1 font-semibold">Baú do grupo</h2>
        <section aria-label="Moedas do baú" className="grid min-w-0 gap-3">
          <CoinPurse coins={coins} />
          {archived ? (
            <p className={sheetEmpty}>Mesa arquivada: o baú fica só para leitura.</p>
          ) : (
            onAdjustCoins && <CoinDeltaForm pending={pending} onAdjust={onAdjustCoins} />
          )}
        </section>
        {error && <p role="alert" className="m-0 text-small text-danger-text">{error}</p>}
        <section aria-labelledby={itemsHeadingId} className="grid min-w-0 gap-3">
          <h3 id={itemsHeadingId} className="m-0 font-display text-h2 font-semibold">Itens no baú</h3>
          {chestItems.length > 0 ? (
            <ul className={list} aria-label="Itens no baú do grupo">
              {chestItems.map((item) => itemRow(item, true))}
            </ul>
          ) : (
            <p className={sheetEmpty}>O baú do grupo está vazio.</p>
          )}
          {canTransfer && ownCharacters.length === 0 && chestItems.length > 0 && (
            <p className={sheetEmpty}>Para mover um item para uma ficha, crie um personagem nesta campanha.</p>
          )}
          {editable && onCreateItem && (
            <ItemForm
              formLabel="Adicionar item ao baú"
              submitLabel="Adicionar item"
              pending={pending}
              onSubmit={(item, _patch, onSaved) => onCreateItem(item, onSaved)}
            />
          )}
        </section>
      </Surface>

      <Surface className="grid min-w-0 gap-4">
        <h2 id={sheetsHeadingId} className="m-0 font-display text-h1 font-semibold">Nas fichas</h2>
        {canTransfer && onTransfer && ownCharacters.length > 0 && (
          <CoinTransferForm
            characters={ownCharacters}
            pending={pending}
            onTransfer={(characterId, direction, moved, onSaved) => onTransfer({ kind: 'coins', characterId, direction, coins: moved }, onSaved)}
          />
        )}
        <section aria-label="Itens nas fichas" className="grid min-w-0 gap-3">
          {charactersWithItems.length === 0 ? (
            <p className={sheetEmpty}>Nenhum item identificado nas fichas.</p>
          ) : (
            charactersWithItems.map(({ character, items: owned }) => {
              const own = character.ownerId === currentUserId;
              return (
                <div key={character.id} className="grid min-w-0 gap-2 rounded-panel border border-border bg-card p-3">
                  <p className="m-0 font-semibold [overflow-wrap:anywhere]">
                    {character.name}
                    <span className="font-normal text-small text-text-secondary">
                      {own ? ' · seu personagem' : ` · de ${character.ownerName}`}
                    </span>
                  </p>
                  {!own && <p className={sheetEmpty}>Só o dono move itens e moedas de ou para esta ficha.</p>}
                  <ul className={list} aria-label={`Itens de ${character.name}`}>
                    {owned.map((item) => itemRow(item, own))}
                  </ul>
                </div>
              );
            })
          )}
        </section>
      </Surface>
      </div>
    </div>
  );
}
