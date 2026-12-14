import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { CampaignDetail, SummaryDraftInput } from '@quest-fast/shared';
import { NextSessionCard } from '../../components/NextSessionCard';
import { SessionPrepActions } from '../../components/SessionPrepActions';
import { Skeleton } from '../../components/Skeleton';
import { SummaryDraftDialog } from '../../components/SummaryDraftDialog';
import { useNotify } from '../../hooks/use-notify';
import { api } from '../../lib/api';
import { worldEntryKey, worldKey } from '../../lib/world-cache';
import { errorMessage, useCampaignScreen } from './campaign-screen';

export function SessionSection({ campaignId }: { campaignId: string }) {
  const { campaign, isMaster, masterWrites } = useCampaignScreen(campaignId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotify();
  const [summaryOpen, setSummaryOpen] = useState(false);

  const saveSession = async (nextSessionAt: string | null) => {
    try {
      const response = await api.setNextSession(campaignId, nextSessionAt);
      queryClient.setQueryData<CampaignDetail>(['campaign', campaignId], (current) =>
        current ? { ...current, nextSessionAt: response.nextSessionAt } : current,
      );
    } catch (error) {
      throw new Error(errorMessage(error), { cause: error });
    }
  };

  const draft = useMutation({
    mutationFn: (input: SummaryDraftInput) => api.createSummaryDraft(campaignId, input),
    onSuccess: ({ entry, draft: info }) => {
      queryClient.setQueryData(worldEntryKey(campaignId, entry.id), { entry });
      void queryClient.invalidateQueries({ queryKey: worldKey(campaignId) });
      setSummaryOpen(false);
      const cut = info.droppedByLimit + info.droppedByText;
      notify({
        variant: 'success',
        title: 'Rascunho criado em Diário',
        description: info.truncated
          ? `Privado. Revise e mude a visibilidade para revelar. O resumo foi cortado: ${cut} ${cut === 1 ? 'evento ficou' : 'eventos ficaram'} de fora.`
          : 'Privado. Revise o texto e mude a visibilidade para revelar à mesa.',
      });
      void navigate({ to: '/campaigns/$campaignId/world', params: { campaignId }, search: { type: 'journal', entry: entry.id } });
    },
  });

  if (!campaign.data) {
    return campaign.isLoading ? <Skeleton shape="panel" label="Carregando a sessão" /> : null;
  }

  return (
    <div className="grid min-w-0 gap-6">
      <NextSessionCard
        nextSessionAt={campaign.data.nextSessionAt}
        canWrite={masterWrites}
        onSet={(iso) => saveSession(iso)}
        onClear={() => saveSession(null)}
      />
      {isMaster && (
        <SessionPrepActions
          canWrite={masterWrites}
          onOpenJournal={() => void navigate({ to: '/campaigns/$campaignId/world', params: { campaignId }, search: { type: 'journal' } })}
          onNewJournal={() => void navigate({ to: '/campaigns/$campaignId/world', params: { campaignId }, search: { type: 'journal', new: 'journal' } })}
          onGenerateSummary={() => setSummaryOpen(true)}
        />
      )}
      {isMaster && summaryOpen && (
        <SummaryDraftDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setSummaryOpen(false);
              draft.reset();
            }
          }}
          onSubmit={(input) => draft.mutate(input)}
          pending={draft.isPending}
          error={draft.isError ? errorMessage(draft.error) : undefined}
        />
      )}
    </div>
  );
}
