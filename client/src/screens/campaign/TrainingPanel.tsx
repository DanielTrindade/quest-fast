import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { TrainingGuide } from '../../components/TrainingGuide';
import { Skeleton } from '../../components/Skeleton';
import { Button } from '../../components/Button';
import { api } from '../../lib/api';
import { errorMessage } from './campaign-screen';

export function TrainingPanel({ campaignId, className }: { campaignId: string; className?: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const training = useQuery({
    queryKey: ['training'],
    queryFn: api.trainingStatus,
    refetchInterval: (query) => (query.state.data?.completed ? false : 15000),
  });
  const completed = training.data?.completed === true;
  useEffect(() => {
    if (completed) void queryClient.invalidateQueries({ queryKey: ['onboarding'] });
  }, [completed, queryClient]);

  const leave = useMutation({
    mutationFn: api.deleteTraining,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['training'] });
      queryClient.removeQueries({ queryKey: ['campaign', campaignId] });
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      void queryClient.invalidateQueries({ queryKey: ['my-characters'] });
      void queryClient.invalidateQueries({ queryKey: ['onboarding'] });
      void navigate({ to: '/campaigns' });
    },
  });

  if (training.isPending) return <Skeleton shape="panel" label="Carregando a mesa de treino…" />;
  if (training.isError) {
    return (
      <div className="grid justify-items-start gap-3">
        <p role="alert" className="m-0 text-body text-danger-text">Não foi possível carregar a mesa de treino.</p>
        <Button variant="secondary" loading={training.isFetching} onClick={() => { void training.refetch(); }}>Tentar novamente</Button>
      </div>
    );
  }
  return (
    <TrainingGuide
      className={className}
      steps={training.data.steps}
      completed={training.data.completed}
      ending={leave.isPending}
      error={leave.isError ? errorMessage(leave.error) : null}
      onEnd={() => leave.mutate()}
      onBackToCampaigns={() => leave.mutate()}
    />
  );
}
