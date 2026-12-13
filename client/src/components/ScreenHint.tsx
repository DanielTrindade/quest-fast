import { useEffect, useId, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Compass } from '@phosphor-icons/react';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

/** A part of the screen, found by its `data-hint` attribute. */
export type HintStop = { target: string; title: string; body: string };

/** The nearest match up the tree, so a page with two copies points at its own. */
function nearest(from: HTMLElement | null, selector: string): HTMLElement | null {
  for (let node = from?.parentElement; node; node = node.parentElement) {
    const found = node.querySelector<HTMLElement>(selector);
    if (found) return found;
  }
  return null;
}

/**
 * The first visit to a screen: an offer to show its parts, then one part at a
 * time with the part itself outlined on the page. Nothing is blocked behind
 * it, and "Agora não" ends it as well as finishing does.
 */
export function ScreenHint({ title, intro, stops, onDone, className }: {
  title: string;
  intro: string;
  stops: HintStop[];
  onDone: () => void;
  className?: string;
}) {
  const id = useId();
  const self = useRef<HTMLElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [index, setIndex] = useState(-1);
  const stop = index >= 0 ? stops[index] : undefined;
  const last = index === stops.length - 1;

  useEffect(() => {
    if (!stop) return;
    const element = nearest(self.current, `[data-hint="${stop.target}"]`);
    if (!element) return;
    element.setAttribute('data-hint-active', '');
    element.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    return () => element.removeAttribute('data-hint-active');
  }, [stop, reduced]);

  return (
    <section ref={self} aria-labelledby={`${id}-title`} data-slot="screen-hint"
      className={cn('fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-30 grid gap-3 rounded-panel border border-border-strong bg-popover p-4 text-popover-foreground elevation-popover animate-in fade-in-0 slide-in-from-bottom-2 duration-(--duration-settle) ease-settle min-[760px]:right-8 min-[760px]:bottom-8 min-[760px]:left-auto min-[760px]:w-80', className)}>
      <div key={index} aria-live="polite" className="grid gap-1 animate-in fade-in-0 duration-(--duration-quick)">
        <h2 id={`${id}-title`} className="m-0 flex items-center gap-2 font-display text-h2 font-semibold">
          {!stop && <Compass size={20} weight="duotone" aria-hidden="true" className="shrink-0 text-accent-text" />}
          {stop?.title ?? title}
        </h2>
        <p className="m-0 text-small text-text-secondary">{stop?.body ?? intro}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-micro text-text-muted tabular-nums">{stop ? `${index + 1} de ${stops.length}` : ''}</span>
        <span className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={onDone} className="text-text-secondary">{stop ? 'Fechar' : 'Agora não'}</Button>
          <Button size="sm" onClick={() => (last ? onDone() : setIndex(index + 1))}>
            {!stop ? 'Mostrar' : last ? 'Entendi' : 'Próxima'}
          </Button>
        </span>
      </div>
    </section>
  );
}
