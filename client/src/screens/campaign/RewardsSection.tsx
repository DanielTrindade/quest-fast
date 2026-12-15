import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RewardDistributionRequest, RewardDistributionResponse } from '@quest-fast/shared';
import { RewardDistributionForm } from '../../components/RewardDistributionForm';
import { Skeleton } from '../../components/Skeleton';
import { Surface } from '../../components/Surface';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api';
import { mergeFeedEvent } from '../../lib/feed-cache';
import { inventoryKey } from '../../lib/inventory-cache';
import { REWARD_CONFLICT_NOTICE, isRewardRequestConflict, newRewardRequestId } from '../../lib/reward-form';
import { errorMessage, useCampaignScreen } from './campaign-screen';

function successNotice(response: RewardDistributionResponse): string {
  const { distribution } = response;
  const count = distribution.characters.length;
  const who = count === 1 ? '1 personagem' : `${count} personagens`;
  return `Recompensas distribuídas para ${who}.`;
}

export function RewardsSection({ campaignId }: { campaignId: string }) {
  const { archived } = useCampaignScreen(campaignId);
  const queryClient = useQueryClient();
  const [formKey, setFormKey] = useState(0);
  const [requestId, setRequestId] = useState(newRewardRequestId);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const characters = useQuery({
    queryKey: ['characters', campaignId],
    queryFn: () => api.characters(campaignId),
  });
  const distribute = useMutation({
    mutationFn: (request: RewardDistributionRequest) => api.distributeRewards(campaignId, request),
    onSuccess: (response) => {
      mergeFeedEvent(queryClient, campaignId, response.event);
      setError(null);
      setNotice(successNotice(response));
      setRequestId(newRewardRequestId());
      setFormKey((current) => current + 1);
      void queryClient.invalidateQueries({ queryKey: ['characters', campaignId] });
      void queryClient.invalidateQueries({ queryKey: ['character', campaignId] });
      void queryClient.invalidateQueries({ queryKey: ['my-characters'] });
      void queryClient.invalidateQueries({ queryKey: inventoryKey(campaignId) });
    },
    onError: (caught) => {
      setNotice(null);
      if (isRewardRequestConflict(caught)) {
        setRequestId(newRewardRequestId());
        setError(REWARD_CONFLICT_NOTICE);
        return;
      }
      setError(errorMessage(caught));
    },
  });

  if (archived) {
    return (
      <Surface>
        <h2 className="m-0 font-display text-h1 font-semibold">Recompensas</h2>
        <p className="m-0 mt-2 text-small text-text-secondary">Mesa arquivada: as recompensas ficam só para leitura.</p>
      </Surface>
    );
  }

  if (characters.isPending) return <Skeleton shape="panel" label="Carregando personagens para recompensas" />;
  if (characters.isError) {
    return (
      <Surface className="grid justify-items-start gap-3">
        <p role="alert" className="m-0 text-body text-danger-text">Não foi possível carregar os personagens.</p>
        <Button variant="secondary" onClick={() => characters.refetch()}>Tentar novamente</Button>
      </Surface>
    );
  }

  return (
    <div className="grid min-w-0 gap-3">
      {notice && <p role="status" className="m-0 text-small text-success-text">{notice}</p>}
      <RewardDistributionForm
        key={formKey}
        characters={characters.data.characters.map(({ id, name, ownerName, level, experience, pendingMilestones }) => ({
          id,
          name,
          ownerName,
          level,
          experience,
          pendingMilestones,
        }))}
        requestId={requestId}
        pending={distribute.isPending}
        error={error}
        onSubmit={(request) => {
          setError(null);
          distribute.mutate(request);
        }}
      />
    </div>
  );
}
