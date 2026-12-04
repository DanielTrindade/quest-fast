import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { EyeSlash, Globe, ImageSquare, UsersThree } from '@phosphor-icons/react';
import {
  QUEST_STATUSES,
  WORLD_ENTRY_TYPES,
  WORLD_LIMITS,
  parseWorldEntry,
  type QuestStatus,
  type WorldEntryFieldErrors,
  type WorldEntryInput,
  type WorldEntryType,
  type WorldEntryView,
  type WorldVisibility,
} from '@quest-fast/shared';
import { QUEST_STATUS_LABELS, VISIBILITY_LABELS, WORLD_TYPE_LABELS } from '../lib/world-labels';
import { Button } from './Button';
import { Field } from './Field';
import { FormFooter } from './FormFooter';
import { SelectField } from './SelectField';
import { checkChip, fieldset, fileButton, form, grid2, legendNote } from './form-styles';
import { segmentedGroup, segmentedRadio } from './ui/segmented';

export type WorldPlayer = { userId: string; name: string };

/** Whether the players of the campaign arrived: only then is an empty list "no players". */
export type PlayersStatus = 'ready' | 'loading' | 'error';

const PLAYERS_MISSING = 'Os jogadores da campanha não carregaram. Tente de novo antes de salvar.';

type Upload = (file: File) => Promise<{ id: string; url: string }>;

const VISIBILITY_HINTS: Record<WorldVisibility, string> = {
  public: 'Todos os membros da campanha leem a entrada.',
  private: 'Só você lê a entrada. Bom para preparar antes de revelar.',
  some: 'Só os jogadores marcados leem a entrada. Os outros nem sabem que ela existe.',
};
const VISIBILITY_ICONS = { public: Globe, private: EyeSlash, some: UsersThree } as const;

function freshState(entry: WorldEntryView | null, type: WorldEntryType) {
  return {
    type: entry?.type ?? type,
    title: entry?.title ?? '',
    body: entry?.body ?? '',
    gmNotes: entry?.master?.gmNotes ?? '',
    visibility: entry?.visibility ?? ('private' as WorldVisibility),
    viewerIds: entry?.master?.viewerIds ?? ([] as string[]),
    questStatus: entry?.questStatus ?? ('active' as QuestStatus),
    sessionDate: entry?.sessionDate ?? '',
    imageAssetId: entry?.master?.imageAssetId ?? (null as string | null),
  };
}

type FormState = ReturnType<typeof freshState>;
type Edit = <K extends keyof FormState>(key: K, value: FormState[K]) => void;

function toInput(state: FormState): WorldEntryInput {
  return {
    type: state.type,
    title: state.title,
    body: state.body,
    gmNotes: state.gmNotes,
    visibility: state.visibility,
    viewerIds: state.visibility === 'some' ? state.viewerIds : [],
    questStatus: state.type === 'quest' ? state.questStatus : null,
    sessionDate: state.type === 'journal' ? state.sessionDate : null,
    imageAssetId: state.imageAssetId,
  };
}

/** The type (fixed once created) and what only a quest or a journal has. */
function TypeFields({ state, edit, errors, fixedType }: {
  state: FormState;
  edit: Edit;
  errors: WorldEntryFieldErrors;
  fixedType: WorldEntryType | null;
}) {
  return (
    <div className={grid2}>
      {fixedType ? (
        <p className="m-0 grid gap-2 text-small">
          <span className="font-medium">Tipo</span>
          <span className="text-text-secondary">{WORLD_TYPE_LABELS[fixedType]} (não muda depois de criada)</span>
        </p>
      ) : (
        <SelectField label="Tipo" value={state.type} onChange={(value) => edit('type', value as WorldEntryType)}>
          {WORLD_ENTRY_TYPES.map((option) => <option key={option} value={option}>{WORLD_TYPE_LABELS[option]}</option>)}
        </SelectField>
      )}
      {state.type === 'quest' && (
        <SelectField label="Status" value={state.questStatus} invalid={Boolean(errors.questStatus)}
          onChange={(value) => edit('questStatus', value as QuestStatus)}>
          {QUEST_STATUSES.map((status) => <option key={status} value={status}>{QUEST_STATUS_LABELS[status]}</option>)}
        </SelectField>
      )}
      {state.type === 'journal' && (
        <Field label="Data da sessão" type="date" required value={state.sessionDate} error={errors.sessionDate}
          onChange={(event) => edit('sessionDate', event.target.value)} />
      )}
    </div>
  );
}

/** Sends a picture and hands back its asset; the busy state goes up so saving waits for it. */
function ImagePicker({ assetId, initialUrl, upload, onChange, onBusy }: {
  assetId: string | null;
  initialUrl: string | null;
  upload: Upload;
  onChange: (assetId: string | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File) => {
    setUploading(true);
    onBusy(true);
    setError(null);
    try {
      const asset = await upload(file);
      onChange(asset.id);
      setUrl(asset.url);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : 'Não foi possível enviar a imagem.');
    } finally {
      setUploading(false);
      onBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      {assetId && url && <img src={url} alt="Imagem atual da entrada" className="size-20 rounded-control border border-border object-cover" />}
      <div className="flex flex-wrap items-center gap-2">
        <label className={fileButton} aria-disabled={uploading || undefined}>
          <ImageSquare size={18} aria-hidden="true" />
          {assetId ? 'Trocar imagem' : 'Enviar imagem'}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void pick(file);
            }} />
        </label>
        {assetId && (
          <Button variant="ghost" type="button" disabled={uploading} onClick={() => onChange(null)}>Remover imagem</Button>
        )}
      </div>
      {error && <p role="alert" className="m-0 basis-full text-small text-danger-text">{error}</p>}
    </div>
  );
}

function ViewerPicker({ players, status, onRetry, viewerIds, invalid, onChange }: {
  players: WorldPlayer[];
  status: PlayersStatus;
  onRetry?: () => void;
  viewerIds: string[];
  invalid: boolean;
  onChange: (viewerIds: string[]) => void;
}) {
  if (status === 'loading') return <p role="status" className="m-0 text-small text-text-secondary">Carregando os jogadores…</p>;
  if (status === 'error') {
    return (
      <div className="grid justify-items-start gap-2">
        <p role="alert" className="m-0 text-small text-danger-text">Não foi possível carregar os jogadores da campanha.</p>
        {onRetry && <Button variant="secondary" type="button" onClick={onRetry}>Tentar novamente</Button>}
      </div>
    );
  }
  if (players.length === 0) return <p className="m-0 text-small text-text-secondary">Ainda não há jogadores na campanha.</p>;
  const chosen = new Set(viewerIds);
  return (
    <fieldset className="m-0 grid gap-2 border-0 p-0">
      <legend className="mb-2 text-small font-medium">Revelar a</legend>
      <div className="flex flex-wrap gap-2">
        {players.map((player) => (
          <label key={player.userId} className={checkChip}>
            <input type="checkbox" checked={chosen.has(player.userId)} aria-invalid={invalid || undefined}
              onChange={(event) =>
                onChange(event.target.checked ? [...viewerIds, player.userId] : viewerIds.filter((id) => id !== player.userId))} />
            <span className="[overflow-wrap:anywhere]">{player.name}</span>
          </label>
        ))}
      </div>
      {viewerIds.length === 0 && (
        <p className="m-0 text-small text-text-secondary">Sem ninguém marcado, a entrada vale como “Só o mestre”.</p>
      )}
    </fieldset>
  );
}

function VisibilityFields({ state, edit, errors, players, playersStatus, onRetryPlayers }: {
  state: FormState;
  edit: Edit;
  errors: WorldEntryFieldErrors;
  players: WorldPlayer[];
  playersStatus: PlayersStatus;
  onRetryPlayers?: () => void;
}) {
  const id = useId();
  return (
    <fieldset className={fieldset}>
      <legend>Quem vê</legend>
      <div className={segmentedGroup} role="radiogroup" aria-label="Visibilidade">
        {(['private', 'some', 'public'] as const).map((visibility) => {
          const Glyph = VISIBILITY_ICONS[visibility];
          return (
            <label key={visibility} className={segmentedRadio}>
              <input type="radio" name={`${id}-visibility`} value={visibility} checked={state.visibility === visibility}
                onChange={() => edit('visibility', visibility)} />
              <Glyph size={18} aria-hidden="true" />
              {VISIBILITY_LABELS[visibility]}
            </label>
          );
        })}
      </div>
      <p className={legendNote}>{VISIBILITY_HINTS[state.visibility]}</p>
      {state.visibility === 'some' && (
        <ViewerPicker players={players} status={playersStatus} onRetry={onRetryPlayers} viewerIds={state.viewerIds} invalid={Boolean(errors.viewerIds)}
          onChange={(viewerIds) => edit('viewerIds', viewerIds)} />
      )}
      {errors.viewerIds && <p role="alert" className="m-0 text-small text-danger-text">{errors.viewerIds}</p>}
    </fieldset>
  );
}

export type WorldEntryFormHandle = { requestClose: () => void };

/**
 * The master's editor of a world entry, for creation and editing.
 * Presentational: it owns the fields, the per-field validation (the same
 * `parseWorldEntry` the server runs) and the discard guard, and hands a valid
 * entry to `onSubmit`. The type is chosen only on creation. A new entry starts
 * private, so nothing reaches the table before the master decides.
 */
export function WorldEntryForm({ entry, type = 'npc', players, playersStatus = 'ready', onRetryPlayers, onSubmit, onRequestClose, pending = false, submitError, ref, uploadImage }: {
  entry: WorldEntryView | null;
  /** The type a new entry starts with: the tab it was created from. */
  type?: WorldEntryType;
  /** The players of the campaign, who may be shown a `some` entry. */
  players: WorldPlayer[];
  /**
   * Until the players arrive, "Alguns jogadores" cannot be saved: an empty
   * list would make the entry private without the master choosing it.
   */
  playersStatus?: PlayersStatus;
  onRetryPlayers?: () => void;
  onSubmit: (input: WorldEntryInput) => void;
  onRequestClose: () => void;
  pending?: boolean;
  submitError?: string;
  ref?: Ref<WorldEntryFormHandle>;
  /** Uploads the entry's image; without it the image is kept as it is and not offered. */
  uploadImage?: Upload;
}) {
  const [state, setState] = useState(() => freshState(entry, type));
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<WorldEntryFieldErrors>({});
  const [initialSnapshot] = useState(() => JSON.stringify(state));
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const dirty = JSON.stringify(state) !== initialSnapshot;

  const edit: Edit = (key, value) => {
    setState((current) => ({ ...current, [key]: value }));
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  };

  // A rejected submit moves focus (and the scroll) to the first invalid field.
  const formRef = useRef<HTMLFormElement>(null);
  const [rejectedSubmits, setRejectedSubmits] = useState(0);
  useEffect(() => {
    if (rejectedSubmits === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [rejectedSubmits]);

  const submit = () => {
    // An image still on its way would be saved as the old one.
    if (uploading) return;
    const result = parseWorldEntry(toInput(state));
    const missingPlayers = state.visibility === 'some' && playersStatus !== 'ready';
    if ('errors' in result || missingPlayers) {
      setErrors({ ...('errors' in result ? result.errors : {}), ...(missingPlayers ? { viewerIds: PLAYERS_MISSING } : {}) });
      setRejectedSubmits((count) => count + 1);
      return;
    }
    setErrors({});
    onSubmit(result.entry);
  };

  const requestClose = () => {
    if (dirty) setConfirmingDiscard(true);
    else onRequestClose();
  };
  useImperativeHandle(ref, () => ({ requestClose }));

  return (
    // noValidate: the browser's own bubble would block the per-field errors.
    <form ref={formRef} noValidate className={form}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}>
      <fieldset className={fieldset}>
        <legend>Entrada</legend>
        <TypeFields state={state} edit={edit} errors={errors} fixedType={entry?.type ?? null} />
        <Field label="Título" required maxLength={WORLD_LIMITS.title} value={state.title} error={errors.title}
          onChange={(event) => edit('title', event.target.value)} />
        {uploadImage && (
          <ImagePicker assetId={state.imageAssetId} initialUrl={entry?.imageUrl ?? null} upload={uploadImage}
            onChange={(assetId) => edit('imageAssetId', assetId)} onBusy={setUploading} />
        )}
      </fieldset>

      <fieldset className={fieldset}>
        <legend>Texto</legend>
        <p className={legendNote}>Aceita markdown: **negrito**, _itálico_, listas com “-” e links.</p>
        <Field label="Para a mesa" asTextarea maxLength={WORLD_LIMITS.text} value={state.body} error={errors.body}
          hint="O que quem vê a entrada lê." className="[&_textarea]:min-h-40"
          onChange={(event) => edit('body', event.target.value)} />
        <Field label="Notas do mestre" asTextarea maxLength={WORLD_LIMITS.text} value={state.gmNotes} error={errors.gmNotes}
          hint="Nunca saem do servidor para um jogador, qualquer que seja a visibilidade."
          onChange={(event) => edit('gmNotes', event.target.value)} />
      </fieldset>

      <VisibilityFields state={state} edit={edit} errors={errors} players={players} playersStatus={playersStatus}
        onRetryPlayers={onRetryPlayers} />

      <FormFooter
        error={submitError}
        confirmingDiscard={confirmingDiscard}
        onKeepEditing={() => setConfirmingDiscard(false)}
        onDiscard={onRequestClose}
        onCancel={requestClose}
        submitLabel={entry ? 'Salvar alterações' : 'Criar entrada'}
        pending={pending}
        busyMessage={uploading ? 'Enviando a imagem…' : undefined}
      />
    </form>
  );
}
