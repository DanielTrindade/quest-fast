import { useRef } from 'react';
import { CaretRight, Crown, Sword, UsersThree, type Icon } from '@phosphor-icons/react';
import type { OnboardingRole } from '@quest-fast/shared';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';

const ROLES: { id: OnboardingRole; title: string; body: string; icon: Icon }[] = [
  { id: 'player', title: 'Vou jogar', body: 'Tenho um convite ou quero trazer meu personagem.', icon: Sword },
  { id: 'master', title: 'Vou mestrar', body: 'Quero montar uma campanha e chamar a mesa.', icon: Crown },
  { id: 'both', title: 'Os dois', body: 'Jogo numa mesa e mestro outra.', icon: UsersThree },
];

/**
 * The first screen of a new account with no table: what the platform is for
 * and one question. The answer sets the first steps, and the product teaches
 * the rest where it is used. Closing it, or "Só quero olhar", counts as seen;
 * nothing behind it waits.
 */
export function OnboardingWelcome({ open, onChoose, onSkip, pending = false, modal = true }: {
  open: boolean;
  onChoose: (role: OnboardingRole) => void;
  onSkip: () => void;
  pending?: boolean;
  /** The lab shows two themes side by side, so it opens without trapping focus. */
  modal?: boolean;
}) {
  const first = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} modal={modal} onOpenChange={(next) => { if (!next) onSkip(); }}>
      <DialogContent onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => { event.preventDefault(); if (modal) first.current?.focus(); }}
        className="w-[min(560px,calc(100vw-32px))] gap-6 p-6 min-[640px]:p-8 max-[639px]:top-auto max-[639px]:bottom-0 max-[639px]:left-0 max-[639px]:w-full max-[639px]:max-w-none max-[639px]:translate-x-0 max-[639px]:translate-y-0 max-[639px]:rounded-b-none max-[639px]:pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="grid gap-2 pr-8">
          <span className="font-display text-h2 text-text-secondary">quest-fast<span className="text-accent-text">.</span></span>
          <DialogTitle className="text-h1 text-balance min-[640px]:text-display">Sua mesa de D&amp;D num lugar só</DialogTitle>
          <DialogDescription className="text-text-secondary">
            Ficha, dados, combate, mapa e chat, ao vivo para todo mundo da mesa. Como você vai começar?
          </DialogDescription>
        </div>
        <ul className="m-0 grid list-none gap-2 p-0">
          {ROLES.map(({ id, title, body, icon: Symbol }, index) => (
            <li key={id}>
              <button ref={index === 0 ? first : undefined} type="button" disabled={pending} onClick={() => onChoose(id)}
                className="group grid w-full cursor-pointer grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 rounded-panel border border-border bg-card p-3 text-left edge-raised transition-[border-color,scale] duration-(--duration-quick) ease-settle hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-default disabled:opacity-60 motion-safe:active:scale-[0.99]">
                <span aria-hidden="true" className="grid size-11 place-items-center rounded-control bg-surface-overlay text-text-secondary transition-colors duration-(--duration-quick) group-hover:bg-accent group-hover:text-accent-fg">
                  <Symbol size={22} weight="duotone" />
                </span>
                <span className="grid min-w-0">
                  <span className="font-display text-h2 font-semibold">{title}</span>
                  <span className="text-small text-text-secondary">{body}</span>
                </span>
                <CaretRight size={16} aria-hidden="true" className="text-text-muted transition-transform duration-(--duration-quick) ease-settle group-hover:translate-x-0.5" />
              </button>
            </li>
          ))}
        </ul>
        <Button variant="ghost" size="sm" onClick={onSkip} disabled={pending} className="justify-self-start text-text-secondary">
          Só quero olhar por enquanto
        </Button>
      </DialogContent>
    </Dialog>
  );
}
