import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from '../../lib/api';

/** Visible copy stays in Portuguese — it is what the table reads. */
export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Algo deu errado. Tente novamente.';
}

/**
 * What every campaign screen needs: the campaign, the viewer's role and id.
 * The auth guard already cached `/api/auth/me`, so reading it costs no round
 * trip and needs no import of the route object (a cycle with the router).
 * `archived` means read-only: the screens drop what would write, and the
 * server answers 409 to anything that slips through (#197).
 */
export function useCampaignScreen(campaignId: string) {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const campaign = useQuery({
    queryKey: ['campaign', campaignId],
    queryFn: () => api.campaign(campaignId),
  });
  const isMaster = campaign.data?.role === 'master';
  const archived = Boolean(campaign.data?.archivedAt);
  return {
    campaign,
    isMaster,
    archived,
    /** The master in a campaign that still writes: who creates, edits and deletes. */
    masterWrites: isMaster && !archived,
    currentUserId: me.data?.user.id ?? '',
  };
}
