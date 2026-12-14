import { useId, useState } from 'react';
import { CalendarBlank, PencilSimple, Trash } from '@phosphor-icons/react';
import { formatDateTime } from '../lib/format';
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '../lib/session-time';
import { Button } from './Button';
import { Field } from './Field';
import { Surface } from './Surface';

function errorText(caught: unknown): string {
  return caught instanceof Error && caught.message ? caught.message : 'Não foi possível salvar a data. Tente de novo.';
}

export function NextSessionCard({ nextSessionAt, canWrite, onSet, onClear }: {
  nextSessionAt: string | null;
  /** The master in a campaign that still writes; archived campaigns only read. */
  canWrite: boolean;
  onSet?: (iso: string) => Promise<void> | void;
  onClear?: () => Promise<void> | void;
}) {
  const headingId = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const startEditing = () => {
    setValue(nextSessionAt ? toDateTimeLocalValue(nextSessionAt) : '');
    setFieldError(undefined);
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const iso = fromDateTimeLocalValue(value);
    if (!iso) {
      setFieldError('Informe a data e a hora da próxima sessão.');
      return;
    }
    if (!onSet) return;
    setPending(true);
    setError(null);
    try {
      await onSet(iso);
      setEditing(false);
      setFieldError(undefined);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPending(false);
    }
  };

  const clear = async () => {
    if (!onClear) return;
    setPending(true);
    setError(null);
    try {
      await onClear();
      setEditing(false);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <section aria-labelledby={headingId} data-slot="next-session" className="grid min-w-0 gap-3">
      <h2 id={headingId} className="m-0 flex items-center gap-2 font-display text-h1 font-semibold">
        <CalendarBlank size={22} aria-hidden="true" className="text-text-secondary" /> Próxima sessão
      </h2>
      <Surface className="grid min-w-0 gap-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-4">
          <div className="grid min-w-0 gap-1">
            {nextSessionAt ? (
              <>
                <p className="m-0 font-display text-h2 font-semibold [overflow-wrap:anywhere]">
                  <time dateTime={nextSessionAt}>{formatDateTime(nextSessionAt)}</time>
                </p>
                <p className="m-0 text-small text-text-secondary">Horário no seu fuso.</p>
              </>
            ) : (
              <>
                <p className="m-0 font-display text-h2 font-semibold">Ainda sem data marcada</p>
                <p className="m-0 text-small text-text-secondary">
                  {canWrite ? 'Defina quando acontece a próxima sessão para a mesa se organizar.' : 'Quando o mestre marcar, a data aparece aqui no seu fuso.'}
                </p>
              </>
            )}
          </div>
          {canWrite && !editing && (
            <div className="flex min-w-0 max-w-full flex-wrap gap-2">
              {nextSessionAt ? (
                <>
                  <Button variant="secondary" type="button" className="max-w-full whitespace-normal" onClick={startEditing} disabled={pending}>
                    <PencilSimple size={18} aria-hidden="true" /> Alterar
                  </Button>
                  <Button variant="ghost" type="button" className="max-w-full whitespace-normal" onClick={() => void clear()} loading={pending}>
                    <Trash size={18} aria-hidden="true" /> Limpar
                  </Button>
                </>
              ) : (
                <Button type="button" className="max-w-full whitespace-normal" onClick={startEditing}>Definir próxima sessão</Button>
              )}
            </div>
          )}
        </div>

        {error && <p role="alert" className="m-0 text-small text-danger-text">{error}</p>}

        {canWrite && editing && (
          <form
            noValidate
            className="grid min-w-0 gap-3 border-t border-border pt-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <Field
              label="Data e hora"
              type="datetime-local"
              required
              value={value}
              error={fieldError}
              hint="No seu fuso horário. Cada pessoa da mesa vê no fuso dela."
              onChange={(event) => {
                setValue(event.target.value);
                if (fieldError) setFieldError(undefined);
              }}
            />
            <div className="flex min-w-0 max-w-full flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                type="button"
                disabled={pending}
                onClick={() => {
                  setEditing(false);
                  setFieldError(undefined);
                  setError(null);
                }}
              >
                Cancelar
              </Button>
              <Button type="submit" loading={pending}>Salvar data</Button>
            </div>
          </form>
        )}
      </Surface>
    </section>
  );
}
