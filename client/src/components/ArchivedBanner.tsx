import { Archive, ArrowCounterClockwise } from '@phosphor-icons/react';
import { Button } from './Button';

/**
 * Stays on top of every screen of an archived campaign: everyone reads, no
 * one writes, and only the master can reopen it (#197).
 */
export function ArchivedBanner({ isMaster, onReopen, reopening = false, error }: {
  isMaster: boolean;
  onReopen?: () => void;
  reopening?: boolean;
  /** Why reopening failed, already in Portuguese. */
  error?: string;
}) {
  return (
    <aside aria-label="Mesa arquivada" data-slot="archived-banner"
      className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 rounded-panel border border-border-strong bg-card px-4 py-3 edge-raised">
      <Archive size={22} weight="duotone" aria-hidden="true" className="shrink-0 text-text-secondary" />
      <div className="grid min-w-0 flex-1 basis-56 gap-0.5">
        <p className="m-0 font-display font-semibold">Mesa arquivada: só leitura.</p>
        <p className="m-0 text-small text-text-secondary">
          {isMaster
            ? 'Todos ainda leem fichas, feed e mundo, mas nada muda nem entra gente nova até você reabrir.'
            : 'Você ainda lê fichas, feed e mundo, mas nada muda até o mestre reabrir a mesa.'}
        </p>
        {error && <p role="alert" className="m-0 text-small text-danger-text">{error}</p>}
      </div>
      {isMaster && onReopen && (
        <Button variant="secondary" loading={reopening} onClick={onReopen}>
          <ArrowCounterClockwise size={18} aria-hidden="true" />
          Reabrir mesa
        </Button>
      )}
    </aside>
  );
}
