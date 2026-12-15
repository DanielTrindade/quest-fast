import { useId, useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import {
  CHARACTER_LIMITS,
  COINS,
  INVENTORY_LIMITS,
  REWARD_LIMITS,
  applyXpGain,
  nextLevelXp,
  splitCoins,
  type Coin,
  type RewardDistributionRequest,
} from '@quest-fast/shared';
import { cn } from '../lib/utils';
import { contentKeys } from '../lib/content-keys';
import { COIN_LABELS } from '../lib/sheet-labels';
import {
  buildRewardDraft,
  emptyCoinDraft,
  isPreviewConfirmable,
  newDraftItem,
  newRewardRequestId,
  toggleRewardRecipient,
  type DraftItem,
  type RewardMode,
  type RewardRecipient,
} from '../lib/reward-form';
import { Badge } from './ui/badge';
import { Button } from './Button';
import { Field } from './Field';
import { SelectField } from './SelectField';
import { Surface } from './Surface';
import { checkChip, legendNote } from './form-styles';
import { segmentedGroup, segmentedRadio } from './ui/segmented';
import { Input } from './ui/input';

export type { RewardRecipient };

const coinGrid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,88px),1fr))] gap-2';
const coinCell = 'grid min-w-0 justify-items-center gap-1 rounded-control border border-border bg-background p-2 text-center';
const coinLabel = 'font-mono text-small font-semibold text-text-secondary';
const form = 'grid min-w-0 gap-5';
const fieldset = 'grid min-w-0 gap-3 rounded-panel border border-border p-4';
const itemCard = 'grid min-w-0 gap-3 rounded-control border border-border bg-background p-3';
const list = 'm-0 grid list-none gap-2 p-0 *:min-w-0';
const previewLine = 'm-0 text-small text-foreground [overflow-wrap:anywhere]';

function pluralMilestones(count: number): string {
  return count === 1 ? '1 marco pendente de evolução' : `${count} marcos pendentes de evolução`;
}

function PreviewReward({ recipients, request }: { recipients: RewardRecipient[]; request: RewardDistributionRequest }) {
  const reward = request.reward;
  if (!reward) return null;
  if (reward.kind === 'milestone') {
    return (
      <section aria-label="Marco" className="grid min-w-0 gap-2">
        <h3 className="m-0 font-display text-h2 font-semibold">Marco</h3>
        <p className={previewLine}>Marco registrado: “{reward.milestone}”.</p>
        <ul className={list} aria-label="Marcos por personagem">
          {recipients.map((recipient) => (
            <li key={recipient.id} className={previewLine}>
              <strong>{recipient.name}</strong>: {pluralMilestones(recipient.pendingMilestones + 1)}.
            </li>
          ))}
        </ul>
        <p className="m-0 text-small text-text-secondary">O marco não vira XP e o nível não sobe sozinho.</p>
      </section>
    );
  }
  return (
    <section aria-label="Experiência" className="grid min-w-0 gap-2">
      <h3 className="m-0 font-display text-h2 font-semibold">Experiência</h3>
      <ul className={list} aria-label="XP por personagem">
        {recipients.map((recipient) => {
          const applied = applyXpGain(recipient.experience, reward.xp);
          if ('error' in applied) {
            return (
              <li key={recipient.id} className="text-small text-danger-text [overflow-wrap:anywhere]">
                <strong>{recipient.name}</strong>: ultrapassa o teto de {CHARACTER_LIMITS.experience.max.toLocaleString('pt-BR')} XP.
              </li>
            );
          }
          const next = nextLevelXp(recipient.level);
          const reached = Boolean(next && applied.experience >= next.xp);
          return (
            <li key={recipient.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small text-foreground [overflow-wrap:anywhere]">
              <span>
                <strong>{recipient.name}</strong>: {recipient.experience.toLocaleString('pt-BR')} → {applied.experience.toLocaleString('pt-BR')} XP.
              </span>
              {reached && next && <Badge variant="accent">Atinge o XP do nível {next.level}</Badge>}
            </li>
          );
        })}
      </ul>
      <p className="m-0 text-small text-text-secondary">O nível não sobe sozinho: o dono ajusta o nível na ficha.</p>
    </section>
  );
}

function PreviewCoins({ recipients, coins }: { recipients: RewardRecipient[]; coins: NonNullable<RewardDistributionRequest['coins']> }) {
  const split = splitCoins(coins, recipients.length);
  if ('error' in split) {
    return <p role="alert" className="m-0 text-small text-danger-text">{split.error}</p>;
  }
  const lines = COINS.filter((coin) => split.total[coin] > 0);
  return (
    <section aria-label="Moedas" className="grid min-w-0 gap-2">
      <h3 className="m-0 font-display text-h2 font-semibold">Moedas</h3>
      <ul className={list} aria-label="Divisão das moedas">
        {lines.map((coin) => (
          <li key={coin} className={previewLine}>
            <strong>{COIN_LABELS[coin].name}</strong>: {split.total[coin].toLocaleString('pt-BR')} no total ·{' '}
            {split.share[coin].toLocaleString('pt-BR')} para cada personagem · sobra para o baú:{' '}
            {split.remainder[coin].toLocaleString('pt-BR')} {COIN_LABELS[coin].short}
          </li>
        ))}
      </ul>
      <p className="m-0 text-small text-text-secondary">Divisão por denominação, sem câmbio. A sobra fica no baú do grupo.</p>
    </section>
  );
}

function PreviewItems({ recipients, items }: { recipients: RewardRecipient[]; items: NonNullable<RewardDistributionRequest['items']> }) {
  if (items.length === 0) return null;
  const names = new Map(recipients.map((recipient) => [recipient.id, recipient.name]));
  return (
    <section aria-label="Itens" className="grid min-w-0 gap-2">
      <h3 className="m-0 font-display text-h2 font-semibold">Itens</h3>
      <ul className={list} aria-label="Itens por destinatário">
        {contentKeys(items).map(({ item, key }) => (
          <li key={key} className={previewLine}>
            <strong>{item.name}</strong> ×{item.quantity} para {names.get(item.characterId) ?? 'personagem'}
            {item.note ? ` — ${item.note}` : ''}.
          </li>
        ))}
      </ul>
    </section>
  );
}

function RewardPreview({
  request,
  recipients,
  error,
  pending,
  valid,
  onSubmit,
  onBack,
}: {
  request: RewardDistributionRequest;
  recipients: RewardRecipient[];
  error: string | null;
  pending: boolean;
  valid: boolean;
  onSubmit: (request: RewardDistributionRequest) => void;
  onBack: () => void;
}) {
  return (
    <Surface className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-1">
        <h2 className="m-0 font-display text-h1 font-semibold">Prévia da distribuição</h2>
        <p className="m-0 text-small text-text-secondary [overflow-wrap:anywhere]">
          Personagens: {recipients.map((character) => character.name).join(', ')}.
        </p>
      </div>
      <div className="grid min-w-0 gap-4">
        <PreviewReward recipients={recipients} request={request} />
        {request.coins && <PreviewCoins recipients={recipients} coins={request.coins} />}
        {request.items && <PreviewItems recipients={recipients} items={request.items} />}
      </div>
      {error && <p role="alert" className="m-0 text-small text-danger-text">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" type="button" disabled={pending} onClick={onBack}>Voltar e editar</Button>
        <Button type="button" loading={pending} disabled={!valid} onClick={() => onSubmit(request)}>
          Confirmar distribuição
        </Button>
      </div>
    </Surface>
  );
}

function RecipientFieldset({
  characters,
  selectedIds,
  pending,
  onToggle,
}: {
  characters: RewardRecipient[];
  selectedIds: string[];
  pending: boolean;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const selectedSet = new Set(selectedIds);
  return (
    <fieldset className={fieldset}>
      <legend className="px-2 font-semibold">Personagens</legend>
      {characters.length === 0 ? (
        <p className="m-0 text-small text-text-muted">Esta campanha ainda não tem personagens.</p>
      ) : (
        <div role="group" aria-label="Personagens participantes" className="flex min-w-0 flex-wrap gap-2">
          {characters.map((character) => (
            <label key={character.id} className={cn(checkChip, 'min-w-0 items-start [overflow-wrap:anywhere]')}>
              <input
                type="checkbox"
                checked={selectedSet.has(character.id)}
                disabled={pending}
                onChange={(event) => onToggle(character.id, event.target.checked)}
              />
              <span className="grid min-w-0 gap-0.5">
                <span className="font-semibold">{character.name}</span>
                <span className="text-small text-text-secondary">
                  {character.ownerName} · nível {character.level} · {character.experience.toLocaleString('pt-BR')} XP
                  {character.pendingMilestones > 0 ? ` · ${pluralMilestones(character.pendingMilestones)}` : ''}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function RewardGrantFieldset({
  idPrefix,
  mode,
  xp,
  milestone,
  pending,
  onModeChange,
  onXpChange,
  onMilestoneChange,
}: {
  idPrefix: string;
  mode: RewardMode;
  xp: string;
  milestone: string;
  pending: boolean;
  onModeChange: (mode: RewardMode) => void;
  onXpChange: (value: string) => void;
  onMilestoneChange: (value: string) => void;
}) {
  return (
    <fieldset className={fieldset}>
      <legend className="px-2 font-semibold">Experiência ou marco</legend>
      <div role="radiogroup" aria-label="Tipo de recompensa" className={segmentedGroup}>
        {([
          ['xp', 'XP'],
          ['milestone', 'Marco'],
          ['treasure', 'Só tesouro'],
        ] as const).map(([value, label]) => (
          <label key={value} className={segmentedRadio}>
            <input
              type="radio"
              name={`${idPrefix}-reward-mode`}
              value={value}
              checked={mode === value}
              disabled={pending}
              onChange={() => onModeChange(value)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {mode === 'xp' && (
        <Field
          label="XP para cada personagem"
          type="number"
          min={REWARD_LIMITS.xp.min}
          max={REWARD_LIMITS.xp.max}
          inputMode="numeric"
          value={xp}
          disabled={pending}
          hint={`Entre ${REWARD_LIMITS.xp.min} e ${REWARD_LIMITS.xp.max.toLocaleString('pt-BR')} XP. Soma ao XP atual; o nível não muda sozinho.`}
          onChange={(event) => onXpChange(event.target.value)}
        />
      )}
      {mode === 'milestone' && (
        <Field
          label="Marco conquistado"
          maxLength={REWARD_LIMITS.milestone}
          value={milestone}
          disabled={pending}
          hint="Registra a conquista sem virar XP e deixa a evolução pendente na ficha."
          onChange={(event) => onMilestoneChange(event.target.value)}
        />
      )}
      {mode === 'treasure' && <p className={legendNote}>Só tesouro: nenhum XP ou marco será registrado.</p>}
    </fieldset>
  );
}

function CoinFieldset({
  draft,
  pending,
  onChange,
}: {
  draft: Record<Coin, string>;
  pending: boolean;
  onChange: (coin: Coin, value: string) => void;
}) {
  return (
    <fieldset className={fieldset}>
      <legend className="px-2 font-semibold">Tesouro em moedas</legend>
      <p className={legendNote}>
        Tesouro novo: informe o total por denominação. Cada personagem selecionado recebe a mesma parte em cada denominação, sem câmbio, e a sobra vai para o baú do grupo.
      </p>
      <div className={coinGrid} role="group" aria-label="Moedas do tesouro">
        {COINS.map((coin) => (
          <label key={coin} className={coinCell}>
            <span aria-hidden="true" className={coinLabel}>{COIN_LABELS[coin].short}</span>
            <Input
              className="px-1 text-center"
              type="number"
              min={0}
              max={CHARACTER_LIMITS.coins}
              inputMode="numeric"
              aria-label={`${COIN_LABELS[coin].name} do tesouro`}
              value={draft[coin]}
              disabled={pending}
              onChange={(event) => onChange(coin, event.target.value)}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ItemFields({
  item,
  selected,
  pending,
  onUpdate,
  onRemove,
}: {
  item: DraftItem;
  selected: RewardRecipient[];
  pending: boolean;
  onUpdate: (patch: Partial<DraftItem>) => void;
  onRemove: () => void;
}) {
  return (
    <div className={itemCard}>
      <div className="flex items-center justify-between gap-2 text-small font-semibold text-text-secondary">
        <span>{item.name.trim() || 'Novo item'}</span>
        <Button variant="ghost" type="button" disabled={pending} onClick={onRemove}>Remover</Button>
      </div>
      <div className="flex min-w-0 flex-wrap items-start gap-3 [&>[data-slot=field]]:flex-[1_1_10rem] [&>[data-slot=field]:first-child]:flex-[2_1_14rem]">
        <Field
          label="Nome do item"
          required
          maxLength={INVENTORY_LIMITS.name}
          value={item.name}
          disabled={pending}
          onChange={(event) => onUpdate({ name: event.target.value })}
        />
        <Field
          label="Quantidade"
          required
          type="number"
          min={INVENTORY_LIMITS.quantity.min}
          max={INVENTORY_LIMITS.quantity.max}
          inputMode="numeric"
          value={item.quantity}
          disabled={pending}
          onChange={(event) => onUpdate({ quantity: event.target.value })}
        />
        <SelectField
          label="Destinatário"
          value={item.characterId}
          disabled={pending || selected.length === 0}
          onChange={(value) => onUpdate({ characterId: value })}
        >
          {selected.length === 0 ? (
            <option value="">Selecione personagens primeiro</option>
          ) : (
            selected.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)
          )}
        </SelectField>
        <Field
          label="Nota (opcional)"
          maxLength={INVENTORY_LIMITS.note}
          value={item.note}
          disabled={pending}
          onChange={(event) => onUpdate({ note: event.target.value })}
        />
      </div>
    </div>
  );
}

function ItemsFieldset({
  items,
  selected,
  pending,
  onAdd,
  onUpdate,
  onRemove,
}: {
  items: DraftItem[];
  selected: RewardRecipient[];
  pending: boolean;
  onAdd: () => void;
  onUpdate: (rowId: string, patch: Partial<DraftItem>) => void;
  onRemove: (rowId: string) => void;
}) {
  return (
    <fieldset className={fieldset}>
      <legend className="px-2 font-semibold">Tesouro em itens</legend>
      <p className={legendNote}>
        Cada item novo vai para um dos personagens selecionados. Itens para o baú do grupo ficam no Inventário.
      </p>
      {items.map((item) => (
        <ItemFields
          key={item.rowId}
          item={item}
          selected={selected}
          pending={pending}
          onUpdate={(patch) => onUpdate(item.rowId, patch)}
          onRemove={() => onRemove(item.rowId)}
        />
      ))}
      <div>
        <Button variant="secondary" type="button" disabled={pending || selected.length === 0} onClick={onAdd}>
          <Plus size={18} aria-hidden="true" /> Adicionar item
        </Button>
      </div>
      {selected.length === 0 && items.length === 0 && (
        <p className={legendNote}>Selecione ao menos um personagem para adicionar itens.</p>
      )}
    </fieldset>
  );
}

export function RewardDistributionForm({
  characters,
  requestId: controlledRequestId,
  pending = false,
  error = null,
  onSubmit,
}: {
  characters: RewardRecipient[];
  requestId?: string;
  pending?: boolean;
  error?: string | null;
  onSubmit: (request: RewardDistributionRequest) => void;
}) {
  const idPrefix = useId();
  const [ownRequestId] = useState(newRewardRequestId);
  const requestId = controlledRequestId ?? ownRequestId;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<RewardMode>('xp');
  const [xp, setXp] = useState('');
  const [milestone, setMilestone] = useState('');
  const [coinDraft, setCoinDraft] = useState(emptyCoinDraft);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [step, setStep] = useState<'edit' | 'preview'>('edit');
  const [previewRequest, setPreviewRequest] = useState<RewardDistributionRequest | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedSet = new Set(selectedIds);
  const characterById = new Map(characters.map((character) => [character.id, character] as const));
  const selected = characters.filter((character) => selectedSet.has(character.id));
  const previewRecipients = previewRequest
    ? previewRequest.characterIds.flatMap((id) => {
      const entry = characterById.get(id);
      return entry ? [entry] : [];
    })
    : [];

  const toggleCharacter = (id: string, checked: boolean) => {
    const next = toggleRewardRecipient(selectedIds, items, id, checked);
    setSelectedIds(next.selectedIds);
    setItems(next.items);
  };

  const updateItem = (rowId: string, patch: Partial<DraftItem>) => {
    setItems((current) => current.map((item) => (item.rowId === rowId ? { ...item, ...patch } : item)));
    setFormError(null);
  };

  const review = () => {
    const built = buildRewardDraft({
      requestId,
      characterIds: selected.map((character) => character.id),
      mode,
      xp,
      milestone,
      coinDraft,
      items,
    });
    if ('error' in built) {
      setFormError(built.error);
      return;
    }
    setFormError(null);
    setPreviewRequest(built.distribution);
    setStep('preview');
  };

  const previewValid = isPreviewConfirmable(previewRequest, characterById);

  if (step === 'preview' && previewRequest) {
    return (
      <RewardPreview
        request={previewRequest}
        recipients={previewRecipients}
        error={error}
        pending={pending}
        valid={previewValid}
        onSubmit={(request) => onSubmit({ ...request, requestId })}
        onBack={() => setStep('edit')}
      />
    );
  }

  return (
    <Surface className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-1">
        <h2 className="m-0 font-display text-h1 font-semibold">Recompensas</h2>
        <p className="m-0 text-small text-text-secondary">
          Distribua XP ou um marco e reparta moedas e itens novos entre os personagens escolhidos. A prévia mostra o resultado antes de confirmar.
        </p>
      </div>
      <form
        className={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          review();
        }}
      >
        <RecipientFieldset characters={characters} selectedIds={selectedIds} pending={pending} onToggle={toggleCharacter} />
        <RewardGrantFieldset
          idPrefix={idPrefix}
          mode={mode}
          xp={xp}
          milestone={milestone}
          pending={pending}
          onModeChange={(value) => {
            setMode(value);
            setFormError(null);
          }}
          onXpChange={(value) => {
            setXp(value);
            setFormError(null);
          }}
          onMilestoneChange={(value) => {
            setMilestone(value);
            setFormError(null);
          }}
        />
        <CoinFieldset
          draft={coinDraft}
          pending={pending}
          onChange={(coin, value) => {
            setCoinDraft((current) => ({ ...current, [coin]: value }));
            setFormError(null);
          }}
        />
        <ItemsFieldset
          items={items}
          selected={selected}
          pending={pending}
          onAdd={() => setItems((current) => [...current, newDraftItem(selected[0]?.id ?? '')])}
          onUpdate={updateItem}
          onRemove={(rowId) => {
            setItems((current) => current.filter((entry) => entry.rowId !== rowId));
            setFormError(null);
          }}
        />
        {formError && <p role="alert" className="m-0 text-small text-danger-text">{formError}</p>}
        <div className="flex flex-wrap justify-end">
          <Button type="submit" disabled={pending}>Ver prévia</Button>
        </div>
      </form>
    </Surface>
  );
}
