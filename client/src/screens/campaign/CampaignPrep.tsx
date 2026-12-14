import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { EmptyState } from '../../components/EmptyState';
import { Surface } from '../../components/Surface';
import { Button } from '../../components/ui/button';
import { CampaignPage } from './CampaignPage';
import { useCampaignScreen } from './campaign-screen';
import { CombatSection } from './CombatSection';
import { ScenesSection } from './ScenesSection';
import { SessionSection } from './SessionSection';
import { TaskHint } from '../../components/TaskHint';
import { tourOpen, useOnboarding, useUpdateOnboarding } from '../../hooks/useOnboarding';
import { prepTask } from '../../lib/prep-task';
import { sceneListQuery } from '../../lib/scene-cache';

/**
 * The scenes, with the tasks that belong to them (see `prepTask`): send the
 * first map, then open it when the session starts. "Agora não" or "Deixar
 * para a sessão" puts both aside.
 */
function PrepScenes({ campaignId }: { campaignId: string }) {
  const { masterWrites } = useCampaignScreen(campaignId);
  const scenes = useQuery(sceneListQuery(campaignId));
  const onboarding = useOnboarding();
  const update = useUpdateOnboarding();
  const data = onboarding.data;
  const guiding = data !== undefined && !tourOpen(data) && !data.onboarding.hintsSeen.includes('prep');
  const which = prepTask({ writes: masterWrites, guiding, scenes: scenes.data?.scenes });
  const dismiss = () => update.mutate({ hintSeen: 'prep' });
  const task = which === 'send-map'
    ? <TaskHint title="Envie o mapa da primeira cena" body="Uma imagem com o grid do lugar. Os jogadores só veem a cena quando você abrir para a mesa."
        dismissLabel="Agora não" onDismiss={dismiss} />
    : which === 'open-scene'
      ? <TaskHint title="Abra a cena quando a sessão começar" body="Ela aparece na Mesa de todos na hora. Até lá, só você vê o mapa."
          dismissLabel="Deixar para a sessão" onDismiss={dismiss} />
      : null;
  return (
    <div className="grid min-w-0 gap-3">
      {task}
      <div data-hint="prep-scenes" data-hint-active={task ? '' : undefined} className="min-w-0 rounded-panel">
        <ScenesSection campaignId={campaignId} />
      </div>
    </div>
  );
}

/**
 * The master's preparation: scenes, encounters and the bestiary, away from
 * the table.
 * A player gets "not found", as the server answers for what is not theirs;
 * the server still refuses every request behind this screen on its own.
 */
export function CampaignPrep({ campaignId }: { campaignId: string }) {
  const { campaign, isMaster, currentUserId } = useCampaignScreen(campaignId);

  if (campaign.isSuccess && !isMaster) {
    return (
      <CampaignPage campaign={campaign} title="Página não encontrada">
        <Surface>
          <EmptyState
            title="Esta página não existe"
            description="O endereço pode estar errado, ou ele não faz parte do que você vê nesta campanha."
            action={(
              <Button asChild variant="secondary">
                <Link to="/campaigns/$campaignId" params={{ campaignId }}>Voltar para a campanha</Link>
              </Button>
            )}
          />
        </Surface>
      </CampaignPage>
    );
  }

  return (
    <CampaignPage campaign={campaign} title="Preparo">
      {isMaster && (
        <div className="grid min-w-0 gap-10">
          <SessionSection campaignId={campaignId} />
          <PrepScenes campaignId={campaignId} />
          <CombatSection campaignId={campaignId} isMaster currentUserId={currentUserId} view="prep" />
        </div>
      )}
    </CampaignPage>
  );
}
