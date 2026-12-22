import { useId } from 'react';
import { BookOpenText, MagicWand, Plus } from '@phosphor-icons/react';
import { Button } from './Button';
import { Surface } from './Surface';

export function SessionPrepActions({ canWrite, onOpenJournal, onNewJournal, onGenerateSummary }: {
  canWrite: boolean;
  onOpenJournal?: () => void;
  onNewJournal?: () => void;
  onGenerateSummary?: () => void;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} data-slot="session-prep-actions" className="grid min-w-0 gap-3">
      <h2 id={headingId} className="m-0 flex items-center gap-2 font-display text-h1 font-semibold">
        <BookOpenText size={22} aria-hidden="true" className="text-text-secondary" /> Preparação e resumo
      </h2>
      <Surface className="flex min-w-0 flex-wrap items-center justify-between gap-4">
        <div className="grid min-w-0 flex-[1_1_16rem] gap-1">
          <p className="m-0 text-body">Notas de preparação e resumos ficam no Diário do Mundo.</p>
          <p className="m-0 text-small text-text-secondary">
            {canWrite
              ? 'Guarde as notas privadas da próxima sessão ou gere um rascunho do resumo a partir do feed. Só a mesa vê depois que você revelar.'
              : 'A mesa está arquivada: o diário continua disponível só para leitura.'}
          </p>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap gap-2">
          {onOpenJournal && (
            <Button variant="secondary" type="button" className="max-w-full whitespace-normal" onClick={onOpenJournal}>
              <BookOpenText size={18} aria-hidden="true" /> Abrir diário
            </Button>
          )}
          {canWrite && onNewJournal && (
            <Button variant="secondary" type="button" className="max-w-full whitespace-normal" onClick={onNewJournal}>
              <Plus size={18} aria-hidden="true" /> Nova nota de preparação
            </Button>
          )}
          {canWrite && onGenerateSummary && (
            <Button type="button" className="max-w-full whitespace-normal" onClick={onGenerateSummary}>
              <MagicWand size={18} aria-hidden="true" /> Gerar resumo do feed
            </Button>
          )}
        </div>
      </Surface>
    </section>
  );
}
