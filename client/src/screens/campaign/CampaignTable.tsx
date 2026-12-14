import { useQuery } from '@tanstack/react-query';
import type { HintStop } from '../../components/ScreenHint';
import { activeSceneQuery } from '../../lib/scene-cache';
import { AreaTargetProvider } from './AreaTargetProvider';
import { AttackRangeProvider } from './AttackRangeProvider';
import { RollBonusProvider } from './RollBonusProvider';
import { FirstVisitHint } from '../Onboarding';
import { CampaignPage } from './CampaignPage';
import { useCampaignScreen } from './campaign-screen';
import { CharactersSection } from './CharactersSection';
import { CombatSection } from './CombatSection';
import { SessionFeed } from './SessionFeed';
import { TableActionPanel } from './TableActionPanel';
import { TableMap } from './TableMap';

const TABLE_STOPS: HintStop[] = [
  {
    target: 'table-panel',
    title: 'A sessão se conduz aqui',
    body: 'No topo, a rodada e de quem é a vez. Em Ações você passa o turno e aplica o dano; o Feed mostra cada rolagem e o Chat é a conversa da mesa.',
  },
  {
    target: 'table-map',
    title: 'O mapa da cena',
    body: 'A cena que você abre no Preparo aparece aqui para todos. Arraste os tokens; o fog esconde o que a mesa ainda não viu.',
  },
  {
    target: 'table-group',
    title: 'Iniciativa e grupo',
    body: 'A fila do combate e os personagens ficam aqui embaixo, com os PV e as condições de cada um.',
  },
];

/**
 * The player learns the Mesa by rolling (the task in Ações); the master of a
 * campaign that still plays gets the walk through its parts.
 */
function TableHint({ campaignId }: { campaignId: string }) {
  const { masterWrites } = useCampaignScreen(campaignId);
  if (!masterWrites) return null;
  return <FirstVisitHint hint="table" title="Primeira vez na Mesa?" stops={TABLE_STOPS}
    intro="Em 30 segundos mostramos onde você conduz a sessão: o turno, o mapa e o grupo." />;
}

/**
 * Where the game is played: the map in the middle (the feed, while no map is
 * open), the side panel with the turn, each role's actions, the dice and the
 * feed, and below the middle the queue of the fight and the group. On a
 * narrow screen the panel comes right after the map, before the feed: the
 * history can be long, and the actions must not wait at the end of it. The
 * order in the markup is that one, so focus follows it too.
 *
 * On a wide screen, with the chat open, the panel takes the whole height and
 * stops scrolling: the chat fills what is left and scrolls inside, the field
 * pinned at the bottom. On a phone the chat keeps its own height.
 */
export function CampaignTable({ campaignId }: { campaignId: string }) {
  const { campaign, isMaster, currentUserId } = useCampaignScreen(campaignId);
  const scene = useQuery(activeSceneQuery(campaignId));
  const feedInMiddle = scene.data === null;

  return (
    <CampaignPage campaign={campaign} title="Mesa">
      {/* An attack's range, asked for in the Ações tab, is drawn on the map. */}
      <AttackRangeProvider campaignId={campaignId}>
      {/* The last area template drawn on the map and the chosen targets of each attacker. */}
      <AreaTargetProvider campaignId={campaignId}>
      {/* The situational modifiers typed in the Ações tab go with every roll made at the Mesa. */}
      <RollBonusProvider campaignId={campaignId}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @min-[860px]:grid-cols-[minmax(0,1fr)_minmax(300px,340px)] @min-[860px]:items-start">
        <div data-hint="table-map" className="min-w-0 @min-[860px]:col-start-1 @min-[860px]:row-start-1">
          <TableMap campaignId={campaignId} isMaster={isMaster} />
        </div>

        <TableActionPanel campaignId={campaignId} isMaster={isMaster} currentUserId={currentUserId} withFeed={!feedInMiddle}
          className="@min-[860px]:sticky @min-[860px]:top-4 @min-[860px]:col-start-2 @min-[860px]:row-span-3 @min-[860px]:row-start-1 @min-[860px]:max-h-[calc(100dvh-2rem)] @min-[860px]:overflow-y-auto @min-[860px]:overscroll-contain @min-[860px]:[&>[data-slot=panel-fade]]:block @min-[860px]:data-[tab=chat]:h-[calc(100dvh-2rem)] @min-[860px]:data-[tab=chat]:overflow-hidden @min-[860px]:data-[tab=chat]:[&>[data-slot=panel-fade]]:hidden @min-[860px]:[&[data-tab=chat]_[data-slot=chat-tab]]:h-auto @min-[860px]:[&[data-tab=chat]_[data-slot=chat-tab]]:max-h-none @min-[860px]:[&[data-tab=chat]_[data-slot=chat-tab]]:min-h-0 @min-[860px]:[&[data-tab=chat]_[data-slot=chat-tab]]:flex-1" />

        {feedInMiddle && (
          <div className="min-w-0 @min-[860px]:col-start-1 @min-[860px]:row-start-2">
            <SessionFeed campaignId={campaignId} currentUserId={currentUserId} />
          </div>
        )}

        <div data-hint="table-group" className={feedInMiddle
          ? 'grid min-w-0 gap-8 @min-[860px]:col-start-1 @min-[860px]:row-start-3'
          : 'grid min-w-0 gap-8 @min-[860px]:col-start-1 @min-[860px]:row-start-2'}>
          <CombatSection campaignId={campaignId} isMaster={isMaster} currentUserId={currentUserId} view="table" />
          <CharactersSection campaignId={campaignId} currentUserId={currentUserId} isMaster={isMaster} />
        </div>
      </div>
      <TableHint campaignId={campaignId} />
      </RollBonusProvider>
      </AreaTargetProvider>
      </AttackRangeProvider>
    </CampaignPage>
  );
}
