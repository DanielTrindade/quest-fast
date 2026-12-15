import { useEffect, useEffectEvent, useId, useState } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';
import type { FirstStep, FirstStepId } from '@quest-fast/shared';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

const FIRST_STEP_COPY: Record<FirstStepId, { title: string; hint: string; action: string }> = {
  'sign-in': { title: 'Entrar com o Discord', hint: 'Sua conta é a mesma do Discord.', action: '' },
  join: { title: 'Entrar numa mesa', hint: 'Abra o link que o mestre mandou ou digite o código do convite.', action: 'Entrar com código' },
  character: { title: 'Criar seu personagem', hint: 'Envie a ficha oficial em PDF ou preencha do zero.', action: 'Criar personagem' },
  roll: { title: 'Fazer sua primeira rolagem', hint: 'Na Mesa, tocando num teste da sua ficha.', action: 'Ir para a Mesa' },
  'create-campaign': { title: 'Criar sua campanha', hint: 'Você vira o mestre e recebe o convite da mesa.', action: 'Criar campanha' },
  invite: { title: 'Enviar o convite', hint: 'Conta assim que você copia o link ou manda pelo WhatsApp.', action: 'Abrir o convite' },
  scene: { title: 'Preparar a primeira cena', hint: 'Envie o mapa no Preparo. Ninguém vê antes de você abrir.', action: 'Ir para o Preparo' },
  train: { title: 'Treinar um combate', hint: 'Opcional. Uma mesa só sua para rolar, atacar, mover um token e conduzir o turno.', action: 'Treinar um combate' },
};

/** How long "Tudo pronto" stays before the line leaves by itself. */
const FINISHED_FOR_MS = 6000;
const RADIUS = 15;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <svg viewBox="0 0 36 36" className="size-9 shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="18" cy="18" r={RADIUS} fill="none" strokeWidth="3.5" className="stroke-border-subtle" />
      <circle cx="18" cy="18" r={RADIUS} fill="none" strokeWidth="3.5" strokeLinecap="round" className="stroke-accent transition-[stroke-dashoffset] duration-700 ease-settle"
        strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - done / Math.max(total, 1))} />
    </svg>
  );
}

function StepMark({ done, current }: { done: boolean; current: boolean }) {
  return (
    <span aria-hidden="true"
      className={cn('grid size-5 shrink-0 place-items-center rounded-full border-2',
        done ? 'border-success bg-success text-accent-fg' : current ? 'border-accent' : 'border-border-strong')}>
      {done && <Check size={12} weight="bold" />}
    </span>
  );
}

const NOTHING_HERE: FirstStepId[] = [];

function StepList({ id, open, steps, next, onDismiss }: {
  id: string; open: boolean; steps: FirstStep[]; next: FirstStep; onDismiss?: () => void;
}) {
  return (
    <div id={id} hidden={!open} className="border-t border-border px-3 py-3">
      <ol className="m-0 grid list-none gap-2 p-0">
        {steps.map((step) => {
          const item = FIRST_STEP_COPY[step.id];
          const current = step === next;
          return (
            <li key={step.id} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3">
              <span className="mt-0.5"><StepMark done={step.done} current={current} /></span>
              <span className="grid min-w-0">
                <span className={cn('text-body', step.done ? 'text-text-muted' : current && 'font-medium')}>
                  {item.title}
                  {step.optional && <span className="text-small text-text-muted"> (opcional)</span>}
                  <span className="sr-only">{step.done ? ' (feito)' : current ? ' (próximo)' : ''}</span>
                </span>
                {current && <span className="text-small text-text-secondary">{item.hint}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {onDismiss && (
        <Button variant="link" size="sm" onClick={onDismiss} className="mt-2 h-auto p-0 text-small text-text-secondary underline">
          Esconder os primeiros passos
        </Button>
      )}
    </div>
  );
}

/** "Tudo pronto" for a few seconds, then `onDismiss`: a clear end that leaves by itself. */
function FinishedLine({ titleId, onDismiss }: { titleId: string; onDismiss?: () => void }) {
  const leave = useEffectEvent(() => onDismiss?.());
  useEffect(() => {
    const timer = setTimeout(leave, FINISHED_FOR_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="flex min-w-0 items-center gap-3 px-3 py-2.5">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-success text-accent-fg transition-[scale,opacity] duration-(--duration-settle) ease-settle starting:scale-90 starting:opacity-0">
        <Check size={18} weight="bold" />
      </span>
      <div className="grid min-w-0">
        <h2 id={titleId} className="m-0 text-small font-normal text-text-muted">Primeiros passos concluídos</h2>
        <p className="m-0 font-display text-body font-semibold">Tudo pronto para jogar</p>
      </div>
    </div>
  );
}

function NextStepLine({ titleId, steps, next, done, total, onStart, onDismiss, here, defaultOpen }: {
  titleId: string; steps: FirstStep[]; next: FirstStep; done: number; total: number; onStart?: (id: FirstStepId) => void;
  onDismiss?: () => void; here: FirstStepId[]; defaultOpen: boolean;
}) {
  const listId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const copy = FIRST_STEP_COPY[next.id];
  const explained = here.includes(next.id);
  return <>
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <Progress done={done} total={total} />
      <div className="grid min-w-0 flex-1 basis-48">
        <h2 id={titleId} className="m-0 text-small font-normal text-text-muted">Primeiros passos, {done} de {total}</h2>
        <p className="m-0 flex flex-wrap items-center gap-2 font-display text-body font-semibold">
          {copy.title}
          {next.optional && <span className="rounded-control border border-border px-1.5 text-small font-normal text-text-secondary">Opcional</span>}
        </p>
        {explained && <p className="m-0 text-small text-text-secondary">{copy.hint}</p>}
      </div>
      {onStart && copy.action && !explained && <Button size="sm" onClick={() => onStart(next.id)}>{copy.action}</Button>}
      <Button variant="ghost" size="icon" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}
        aria-label={open ? 'Recolher os primeiros passos' : 'Ver todos os primeiros passos'} className="text-text-secondary">
        <CaretDown size={16} aria-hidden="true" className={cn('transition-transform duration-(--duration-quick) ease-settle', open && 'rotate-180')} />
      </Button>
    </div>
    <StepList id={listId} open={open} steps={steps} next={next} onDismiss={onDismiss} />
  </>;
}

/**
 * The first steps as one line: progress, the next step and its button. The
 * whole list opens on demand, so the page keeps its own content on top. Once
 * every step is done the line says "Tudo pronto" for a few seconds and leaves
 * by itself (`onDismiss`); "Esconder" in the list puts it away earlier.
 */
export function FirstSteps({ steps, onStart, onDismiss, here = NOTHING_HERE, defaultOpen = false, className }: {
  steps: FirstStep[];
  onStart?: (id: FirstStepId) => void;
  onDismiss?: () => void;
  /** Steps done on the screen the line sits on: the line says how, instead of a button to the same place. */
  here?: FirstStepId[];
  defaultOpen?: boolean;
  className?: string;
}) {
  const titleId = useId();
  const required = steps.filter((step) => !step.optional);
  const optional = steps.filter((step) => step.optional);
  const done = required.filter((step) => step.done).length;
  const next = required.find((step) => !step.done) ?? optional.find((step) => !step.done);
  return (
    <section aria-labelledby={titleId} data-slot="first-steps"
      className={cn('@container min-w-0 rounded-panel border border-border bg-card edge-raised', className)}>
      {next
        ? <NextStepLine titleId={titleId} steps={steps} next={next} done={done} total={required.length}
            onStart={onStart} onDismiss={onDismiss} here={here} defaultOpen={defaultOpen} />
        : <FinishedLine titleId={titleId} onDismiss={onDismiss} />}
    </section>
  );
}
