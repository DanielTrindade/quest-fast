import { FlagCheckered, Sparkle } from '@phosphor-icons/react';
import { advancementStatus } from '@quest-fast/shared';

export function AdvancementNotice({ level, experience, pendingMilestones }: {
  level: number;
  experience: number;
  pendingMilestones: number;
}) {
  const status = advancementStatus(level, experience, pendingMilestones);
  const notices: Array<{ key: string; icon: typeof Sparkle; text: string }> = [];
  if (status.pendingMilestones > 0) {
    const count = status.pendingMilestones;
    notices.push({
      key: 'milestone',
      icon: FlagCheckered,
      text: count === 1
        ? 'Marco pendente de evolução: o nível não sobe sozinho; o dono ajusta o nível na ficha para consumir o marco.'
        : `${count} marcos pendentes de evolução: o nível não sobe sozinho; cada nível ganho na ficha consome um marco.`,
    });
  }
  if (status.nextLevel?.reached) {
    notices.push({
      key: 'xp',
      icon: Sparkle,
      text: `XP suficiente para o nível ${status.nextLevel.level} (${status.nextLevel.xp.toLocaleString('pt-BR')} XP): o nível não sobe sozinho.`,
    });
  }
  if (notices.length === 0) return null;
  return (
    <section aria-label="Evolução pendente" className="grid min-w-0 gap-1.5 rounded-control border border-border-strong bg-background px-3 py-2 text-small text-foreground">
      {notices.map(({ key, icon: Icon, text }) => (
        <p key={key} className="m-0 flex items-start gap-2 [overflow-wrap:anywhere] [&>svg]:mt-0.5 [&>svg]:shrink-0 [&>svg]:text-accent-text">
          <Icon size={16} aria-hidden="true" />
          <span>{text}</span>
        </p>
      ))}
    </section>
  );
}
