import { useId, useState, type MouseEvent } from 'react';
import { Archive, CaretDown } from '@phosphor-icons/react';
import type { CampaignSummary } from '@quest-fast/shared';
import { formatDate } from '../lib/format';
import { cn } from '../lib/utils';
import { Badge } from './Badge';
import { stack } from './layout-styles';
import { Badge as UIBadge } from './ui/badge';

const card = 'grid min-w-0 gap-1 rounded-panel border border-border bg-card p-4 text-foreground no-underline edge-raised transition-[background-color,border-color,transform] duration-(--duration-quick) ease-settle hover:border-border-strong hover:bg-muted motion-safe:active:scale-[0.99]';

/** Where a campaign lives in the app; the screen routes there. */
const campaignHref = (id: string) => `/campaigns/${id}`;

function CampaignCard({ campaign, onNavigate }: { campaign: CampaignSummary; onNavigate?: (href: string) => void }) {
  const href = campaignHref(campaign.id);
  const onClick = (event: MouseEvent) => {
    if (!onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(href);
  };
  const archived = campaign.archivedAt !== null;
  return (
    // The whole card is the target: a link inside a surface makes the
    // surface look clickable while only the text is.
    <a href={href} onClick={onClick} className={cn(card, archived && 'bg-surface')}>
      <span className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className={cn('font-display text-h2 font-semibold [overflow-wrap:anywhere]', archived && 'text-text-secondary')}>{campaign.name}</span>
        <span className="flex flex-wrap gap-2">
          {archived && <UIBadge variant="secondary"><Archive weight="regular" aria-hidden="true" />Arquivada</UIBadge>}
          {/* Role and Badge share the same vocabulary, so no mapping. */}
          <Badge role={campaign.role} />
        </span>
      </span>
      {campaign.description && <span className="line-clamp-2 text-small text-text-secondary">{campaign.description}</span>}
      <span className="text-micro text-text-muted">
        {archived ? `Arquivada em ${formatDate(campaign.archivedAt!)}` : `Entrou em ${formatDate(campaign.joinedAt)}`}
      </span>
    </a>
  );
}

/**
 * The account's campaigns: the open ones first, the archived ones below in a
 * section that starts closed, so a campaign made by mistake stops being in
 * the way without disappearing (#197).
 */
export function CampaignList({ campaigns, onNavigate }: {
  campaigns: CampaignSummary[];
  onNavigate?: (href: string) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const archivedId = useId();
  const open = campaigns.filter((campaign) => campaign.archivedAt === null);
  const archived = campaigns.filter((campaign) => campaign.archivedAt !== null);

  return (
    <div data-slot="campaign-list" className="grid gap-6">
      {open.length > 0
        ? <ul className={cn(stack, 'm-0 list-none p-0')}>
            {open.map((campaign) => <li key={campaign.id}><CampaignCard campaign={campaign} onNavigate={onNavigate} /></li>)}
          </ul>
        : <p className="m-0 text-small text-text-muted">Nenhuma mesa aberta. As arquivadas estão logo abaixo.</p>}

      {archived.length > 0 && (
        <section aria-labelledby={`${archivedId}-title`} className="grid gap-3">
          <h2 id={`${archivedId}-title`} className="m-0">
            <button type="button" aria-expanded={showArchived} aria-controls={archivedId} onClick={() => setShowArchived((value) => !value)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border-0 bg-transparent px-1 font-display text-body font-semibold text-text-secondary hover:text-foreground">
              <CaretDown size={16} aria-hidden="true" className={cn('transition-transform duration-(--duration-quick) ease-settle', !showArchived && '-rotate-90')} />
              Arquivadas <span className="font-mono text-small tabular-nums text-text-muted">({archived.length})</span>
            </button>
          </h2>
          <ul id={archivedId} hidden={!showArchived} className={cn(stack, 'm-0 list-none p-0')}>
            {archived.map((campaign) => <li key={campaign.id}><CampaignCard campaign={campaign} onNavigate={onNavigate} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
