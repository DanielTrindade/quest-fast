import { useId } from 'react';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

/**
 * One thing to do on this screen, right above the control that does it. It
 * asks for an action instead of pointing at regions, and it leaves when the
 * action happens; the screen decides that from the server's answer, so there
 * is no "done" button. The optional way out puts it aside for good.
 */
export function TaskHint({ title, body, dismissLabel, onDismiss, className }: {
  title: string;
  body: string;
  dismissLabel?: string;
  onDismiss?: () => void;
  className?: string;
}) {
  const id = useId();
  return (
    <aside aria-labelledby={id} data-slot="task-hint"
      className={cn('grid gap-1 rounded-panel border border-accent bg-accent/10 px-4 py-3 transition-[opacity,translate] duration-(--duration-settle) ease-settle starting:translate-y-1 starting:opacity-0', className)}>
      <p id={id} className="m-0 font-display text-body font-semibold">{title}</p>
      <p className="m-0 text-small text-text-secondary">{body}</p>
      {onDismiss && dismissLabel && (
        <Button variant="link" size="sm" onClick={onDismiss} className="h-auto justify-self-start p-0 text-small text-text-secondary underline">
          {dismissLabel}
        </Button>
      )}
    </aside>
  );
}
