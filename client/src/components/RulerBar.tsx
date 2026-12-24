import { RULER_LIMITS } from '@quest-fast/shared';
import { Button } from './ui/button';

/** The viewer's measure over the map (#193): the canvas has no text for a screen reader, so the distance is said here. */
export function RulerBar({ label, points, full, onUndo, onClear }: {
  /** "8 casas, 12 m". */
  label: string; points: number; full: boolean; onUndo: () => void; onClear: () => void;
}) {
  return (
    <div role="group" aria-label="Régua"
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-panel border border-border bg-card p-1 edge-raised">
      <p className="m-0 px-2 text-small tabular-nums text-foreground" aria-live="polite">
        {label}
        {full && <span className="text-text-secondary"> (limite de {RULER_LIMITS.maxPoints} pontos)</span>}
      </p>
      {points > 1 && <Button variant="ghost" size="sm" className="px-2" onClick={onUndo}>Desfazer</Button>}
      <Button variant="ghost" size="sm" className="px-2" onClick={onClear}>Limpar</Button>
    </div>
  );
}
