import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { EmptyState } from '../../components/EmptyState';
import { Surface } from '../../components/Surface';
import { Button } from '../../components/ui/button';
import { CampaignPage } from './CampaignPage';
import { useCampaignScreen } from './campaign-screen';
import { CombatSection } from './CombatSection';
import { ScenesSection } from './ScenesSection';
import { TaskHint } from '../../components/TaskHint';
import { tourOpen, useOnboarding, useTask, useUpdateOnboarding } from '../../hooks/useOnboarding';
import { sceneListQuery } from '../../lib/scene-cache';

/**
 * The scenes, with the tasks that belong to them: send the first map (a first
 * step), then open it when the session starts. Opening waits for the session
 * day, so it is only a task here, not a step of the trail. "Agora não" or
 * "Deixar para a sessão" puts both aside.
 */
function PrepScenes({ campaignId }: { campaignId: string }) {
  const { masterWrites } = useCampaignScreen(campaignId);
  const send = useTask('scene', 'prep');
  const scenes = useQuery(sceneListQuery(campaignId));
  const onboarding = useOnboarding();
  const update = useUpdateOnboarding();
  const data = onboarding.data;
  const list = scenes.data?.scenes ?? [];
  const open = {
    show: data !== undefined && !tourOpen(data) && !data.onboarding.hintsSeen.includes('prep')
      && list.length > 0 && !list.some((scene) => scene.active),
    dismiss: () => update.mutate({ hintSeen: 'prep' }),
  };
  const task = !masterWrites ? null : send.show
    ? <TaskHint title="Envie o mapa da primeira cena" body="Uma imagem com o grid do lugar. Os jogadores só veem a cena quando você abrir para a mesa."
        dismissLabel="Agora não" onDismiss={send.dismiss} />
    : open.show
      ? <TaskHint title="Abra a cena quando a sessão começar" body="Ela aparece na Mesa de todos na hora. Até lá, só você vê o mapa."
          dismissLabel="Deixar para a sessão" onDismiss={open.dismiss} />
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
          <PrepScenes campaignId={campaignId} />
          <CombatSection campaignId={campaignId} isMaster currentUserId={currentUserId} view="prep" />
        </div>
      )}
    </CampaignPage>
  );
}
