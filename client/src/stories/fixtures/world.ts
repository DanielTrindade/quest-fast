import type { WorldEntrySummary, WorldEntryView } from '@quest-fast/shared';
import type { WorldPlayer } from '../../components/WorldEntryForm';
import { PORTRAIT } from './my-characters';

const at = '2026-12-01T20:00:00.000Z';

export const worldPlayers: WorldPlayer[] = [
  { userId: 'u-rafael', name: 'Rafael' },
  { userId: 'u-bruna', name: 'Bruna' },
  { userId: 'u-caio', name: 'Caio Mendonça de Albuquerque' },
];

export const gorvan: WorldEntryView = {
  id: 'gorvan',
  type: 'npc',
  title: 'Mestre Gorvan',
  imageUrl: PORTRAIT,
  questStatus: null,
  sessionDate: null,
  visibility: 'public',
  createdAt: at,
  updatedAt: at,
  body: [
    'Ferreiro de Phandalin, **mal-humorado** e honesto. Conserta armas pela metade do preço para quem ajudou a vila.',
    '',
    '- Odeia os Marcas Rubras',
    '- Tem uma filha, _Lia_, que sumiu há dois meses',
    '',
    'Mais sobre a vila no [guia de Phandalin](https://example.com/phandalin).',
  ].join('\n'),
  master: {
    gmNotes: 'É ele quem vende armas aos **Marcas Rubras**. Se pressionado (CD 15 Intuição), entrega o esconderijo.',
    viewerIds: [],
    imageAssetId: 'asset-gorvan',
  },
};

export const handout: WorldEntryView = {
  id: 'carta',
  type: 'location',
  title: 'Carta do tio sobre a Mina Perdida',
  imageUrl: null,
  questStatus: null,
  sessionDate: null,
  visibility: 'some',
  createdAt: at,
  updatedAt: at,
  body: '> Sobrinho, a entrada fica atrás da cachoeira. Não confie no capataz.\n\n— Tio Gundren',
  master: { gmNotes: '', viewerIds: ['u-rafael', 'u-bruna'], imageAssetId: null },
};

export const quest: WorldEntryView = {
  id: 'resgate',
  type: 'quest',
  title: 'Resgatar Gundren',
  imageUrl: null,
  questStatus: 'active',
  sessionDate: null,
  visibility: 'public',
  createdAt: at,
  updatedAt: at,
  body: 'Gundren foi levado pelos goblins do Clã Cragmaw. A trilha segue para o norte.',
  master: { gmNotes: 'Ele está no Castelo Cragmaw, não no esconderijo.', viewerIds: [], imageAssetId: null },
};

export const journal: WorldEntryView = {
  id: 'sessao-1',
  type: 'journal',
  title: 'Sessão 1: emboscada na estrada',
  imageUrl: null,
  questStatus: null,
  sessionDate: '2026-11-13',
  visibility: 'public',
  createdAt: at,
  updatedAt: at,
  body: 'O grupo caiu numa emboscada goblin a meio dia de Phandalin. Thorin quase caiu; Elara achou o mapa.',
  master: null,
};

/** What a player receives: no notes, no viewer list. */
export const forPlayer = (entry: WorldEntryView): WorldEntryView => ({ ...entry, master: null });

const summary = (entry: WorldEntryView): WorldEntrySummary => ({
  id: entry.id,
  type: entry.type,
  title: entry.title,
  imageUrl: entry.imageUrl,
  questStatus: entry.questStatus,
  sessionDate: entry.sessionDate,
  visibility: entry.visibility,
  createdAt: entry.createdAt,
  updatedAt: entry.updatedAt,
});

export const worldSummaries: WorldEntrySummary[] = [
  summary(gorvan),
  { ...summary(gorvan), id: 'sildar', title: 'Sildar Hallwinter', imageUrl: null, visibility: 'private' },
  { ...summary(gorvan), id: 'iarno', title: 'Iarno “Cajado de Vidro” Albrek, o mago traidor da Ordem', imageUrl: null, visibility: 'some' },
  summary(handout),
  { ...summary(handout), id: 'phandalin', title: 'Phandalin', visibility: 'public' },
  summary(quest),
  { ...summary(quest), id: 'goblins', title: 'Limpar a trilha dos goblins', questStatus: 'completed' },
  { ...summary(quest), id: 'orcs', title: 'Expulsar os orcs do Cume Wyvern', questStatus: 'failed' },
  { ...summary(journal), visibility: 'public' },
  { ...summary(journal), id: 'sessao-2', title: 'Sessão 2: Phandalin', sessionDate: '2026-11-20' },
];

/** The same world as a player sees it: no private entry, no one else's handout. */
export const playerSummaries: WorldEntrySummary[] = worldSummaries.filter((entry) => entry.visibility !== 'private' && entry.id !== 'iarno');
