import { useState } from 'react';
import { parseSummaryDraftInput, SESSION_SUMMARY_LIMITS, type SummaryDraftFieldErrors, type SummaryDraftInput } from '@quest-fast/shared';
import { fromDateTimeLocalValue, viewerTimeZone } from '../lib/session-time';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Field } from './Field';
import { dialogActions } from './layout-styles';

export function SummaryDraftDialog({ open, onOpenChange, onSubmit, pending = false, error, modal }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: SummaryDraftInput) => void;
  pending?: boolean;
  error?: string;
  /** Only for the Storybook checks, which show the dialog open and not modal. */
  modal?: boolean;
}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [errors, setErrors] = useState<SummaryDraftFieldErrors>({});
  const timezone = viewerTimeZone();

  const submit = () => {
    const parsed = parseSummaryDraftInput({
      from: fromDateTimeLocalValue(from) ?? '',
      to: fromDateTimeLocalValue(to) ?? '',
      timezone,
    });
    if ('errors' in parsed) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    onSubmit(parsed.input);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      modal={modal}
      title="Gerar resumo pelo feed"
      description="O rascunho vira um diário privado. Revise o texto e mude a visibilidade no editor do Mundo quando quiser revelar à mesa."
      className="w-[min(620px,calc(100vw-32px))]"
    >
      <form
        noValidate
        className="@container grid min-w-0 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="grid min-w-0 gap-4 @min-[480px]:grid-cols-2">
          <Field
            label="Início da sessão"
            type="datetime-local"
            required
            value={from}
            error={errors.from}
            onChange={(event) => {
              setFrom(event.target.value);
              if (errors.from) setErrors((current) => ({ ...current, from: undefined }));
            }}
          />
          <Field
            label="Fim da sessão"
            type="datetime-local"
            required
            value={to}
            error={errors.to}
            onChange={(event) => {
              setTo(event.target.value);
              if (errors.to) setErrors((current) => ({ ...current, to: undefined }));
            }}
          />
        </div>
        <p className="m-0 text-small text-text-secondary [overflow-wrap:anywhere]">
          Período de até {SESSION_SUMMARY_LIMITS.maxPeriodMs / (60 * 60 * 1000)} horas, no seu fuso ({timezone}). O resumo traz até {SESSION_SUMMARY_LIMITS.maxEvents} eventos e{' '}
          {SESSION_SUMMARY_LIMITS.maxText.toLocaleString('pt-BR')} caracteres, e avisa quando cortar. Rolagens secretas e o que os jogadores não veem ficam de fora.
        </p>
        {errors.timezone && <p role="alert" className="m-0 text-small text-danger-text">{errors.timezone}</p>}
        {error && <p role="alert" className="m-0 text-small text-danger-text">{error}</p>}
        <div className={dialogActions}>
          <Button variant="secondary" type="button" onClick={() => onOpenChange(false)} disabled={pending}>Cancelar</Button>
          <Button type="submit" loading={pending}>Gerar rascunho</Button>
        </div>
      </form>
    </Dialog>
  );
}
