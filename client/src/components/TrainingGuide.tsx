import { useId, useState } from 'react';
import { Check } from '@phosphor-icons/react';
import type { TrainingStep, TrainingStepId } from '@quest-fast/shared';
import { Button } from './Button';
import { cn } from '../lib/utils';

const STEP_COPY: Record<TrainingStepId, { title: string; hint: string }> = {
  roll: {
    title: 'Rolar pela ficha',
    hint: 'Na aba Ações, toque num teste da ficha ou abra a ficha e role. O resultado aparece no feed.',
  },
  attack: {
    title: 'Atacar o monstro com alvo e dano',
    hint: 'No combate, escolha o Goblin como alvo e ataque. Se errar, passe o turno e tente de novo.',
  },
  move: {
    title: 'Mover o token no mapa',
    hint: 'Arraste o seu token para outra casa do mapa, ou use as setas na lista de tokens.',
  },
  damage: {
    title: 'Aplicar o dano pendente',
    hint: 'Depois de um acerto, o dano do Goblin fica pendente no painel do mestre. Aplique-o para concluir.',
  },
  turn: {
    title: 'Passar o turno',
    hint: 'No topo do combate, use "Próximo turno" para passar a vez.',
  },
};

function StepMark({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-5 shrink-0 place-items-center rounded-full border-2',
        done ? 'border-success bg-success text-accent-fg' : 'border-border-strong',
      )}
    >
      {done && <Check size={12} weight="bold" />}
    </span>
  );
}

export function TrainingGuide({
  steps,
  completed,
  ending = false,
  error = null,
  onEnd,
  onBackToCampaigns,
  className,
}: {
  steps: TrainingStep[];
  completed: boolean;
  ending?: boolean;
  error?: string | null;
  onEnd?: () => void;
  onBackToCampaigns?: () => void;
  className?: string;
}) {
  const titleId = useId();
  const [confirming, setConfirming] = useState(false);

  if (completed) {
    return (
      <section
        aria-labelledby={titleId}
        data-slot="training-guide"
        className={cn('grid min-w-0 gap-3 rounded-panel border border-success bg-success-surface p-4', className)}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-success text-accent-fg"
          >
            <Check size={20} weight="bold" />
          </span>
          <div className="grid min-w-0 gap-1">
            <h2 id={titleId} className="m-0 font-display text-h2 font-semibold">
              Você está pronto para a mesa de verdade
            </h2>
            <p className="m-0 text-small text-text-secondary [overflow-wrap:anywhere]">
              Você rolou pela ficha, atacou com alvo e dano, moveu o token e conduziu o turno. Agora é só criar sua mesa ou entrar na de alguém.
            </p>
          </div>
        </div>
        {error && <p role="alert" className="m-0 text-small text-danger-text [overflow-wrap:anywhere]">{error}</p>}
        <div>
          <Button loading={ending} disabled={!onBackToCampaigns} onClick={onBackToCampaigns}>
            Voltar às campanhas
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby={titleId}
      data-slot="training-guide"
      className={cn('grid min-w-0 gap-4 rounded-panel border border-border bg-card p-4 edge-raised', className)}
    >
      <div className="grid min-w-0 gap-1">
        <h2 id={titleId} className="m-0 font-display text-h2 font-semibold">Treine um combate</h2>
        <p className="m-0 text-small text-text-secondary [overflow-wrap:anywhere]">
          Esta mesa é só sua e não aparece nas suas campanhas. Cada passo é confirmado pelo servidor quando a ação acontece.
        </p>
      </div>
      <ol className="m-0 grid list-none gap-2 p-0" aria-label="Passos do treino">
        {steps.map((step) => {
          const copy = STEP_COPY[step.id];
          return (
            <li key={step.id} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3">
              <span className="mt-0.5"><StepMark done={step.done} /></span>
              <span className="grid min-w-0 gap-0.5">
                <span className={cn('text-body', step.done ? 'text-text-muted' : 'font-medium')}>
                  {copy.title}
                  <span className="sr-only">{step.done ? ' (feito)' : ' (pendente)'}</span>
                </span>
                {!step.done && <span className="text-small text-text-secondary [overflow-wrap:anywhere]">{copy.hint}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {error && <p role="alert" className="m-0 text-small text-danger-text [overflow-wrap:anywhere]">{error}</p>}
      {!confirming ? (
        <div>
          <Button variant="ghost" disabled={!onEnd || ending} onClick={() => setConfirming(true)}>
            Encerrar treino
          </Button>
        </div>
      ) : (
        <div
          role="group"
          aria-label="Encerrar treino?"
          className="grid min-w-0 gap-2 rounded-control border border-danger-text/40 bg-danger-surface p-3"
        >
          <p className="m-0 text-small text-text-secondary [overflow-wrap:anywhere]">
            Apagar a mesa de treino, a ficha e o histórico? As suas campanhas de verdade não mudam.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" loading={ending} disabled={!onEnd} onClick={onEnd}>Apagar treino</Button>
            <Button variant="secondary" disabled={ending} onClick={() => setConfirming(false)}>Manter treino</Button>
          </div>
        </div>
      )}
    </section>
  );
}
