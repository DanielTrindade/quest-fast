import {
  Outlet,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { isWorldEntryType, safeReturnPath, type WorldEntryType } from '@quest-fast/shared';
import { Toaster } from './components/Toast';
import { ApiError, api } from './lib/api';
import { AccountBar } from './screens/AccountBar';
import { CampaignWorkspace } from './screens/CampaignWorkspace';
import { CampaignOverview } from './screens/campaign/CampaignOverview';
import { CampaignPlayers } from './screens/campaign/CampaignPlayers';
import { CampaignPrep } from './screens/campaign/CampaignPrep';
import { CampaignWorld } from './screens/campaign/CampaignWorld';
import { CampaignTable } from './screens/campaign/CampaignTable';
import { Campaigns } from './screens/Campaigns';
import { Invite } from './screens/Invite';
import { Login } from './screens/Login';
import { MyCharacters } from './screens/MyCharacters';
import { OnboardingGate } from './screens/Onboarding';

type RouterContext = { queryClient: QueryClient };

const meQuery = { queryKey: ['me'], queryFn: api.me };

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <>
      <Outlet />
      <Toaster />
    </>
  ),
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  // Keys are omitted when absent, so navigating to /login does not start
  // requiring `search`.
  validateSearch: (search: Record<string, unknown>): { error?: 'discord'; next?: string } => {
    const next = safeReturnPath(search.next);
    return {
      ...(search.error === 'discord' ? { error: 'discord' as const } : {}),
      ...(next ? { next } : {}),
    };
  },
  component: function LoginScreen() {
    const { error, next } = loginRoute.useSearch();
    return <Login failed={error === 'discord'} next={next} />;
  },
});

const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite/$code',
  validateSearch: (search: Record<string, unknown>): { join?: true; error?: 'discord' } => ({
    ...(search.join === 1 || search.join === '1' || search.join === true ? { join: true as const } : {}),
    ...(search.error === 'discord' ? { error: 'discord' as const } : {}),
  }),
  component: function InviteScreen() {
    const { code } = inviteRoute.useParams();
    const { join, error } = inviteRoute.useSearch();
    return <Invite code={code} join={join === true} failed={error === 'discord'} />;
  },
});

/**
 * Pathless route guarding everything that requires a session. The check is a
 * real API call: the client does not decide on its own whether it is signed in.
 */
const authenticatedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'authenticated',
  beforeLoad: async ({ context, location }) => {
    try {
      const { user } = await context.queryClient.ensureQueryData(meQuery);
      return { user };
    } catch (error) {
      if (error instanceof ApiError && error.unauthenticated) {
        const next = safeReturnPath(location.href);
        throw redirect({ to: '/login', search: next && !next.startsWith('/login') ? { next } : {} });
      }
      throw error;
    }
  },
  component: function Authenticated() {
    return (
      <div className="min-h-dvh bg-surface text-text-primary">
        <Outlet />
        <OnboardingGate />
      </div>
    );
  },
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/campaigns' });
  },
});

const campaignsRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: '/campaigns',
  component: function CampaignListScreen() {
    const { user } = authenticatedRoute.useRouteContext();
    return <><AccountBar name={user.name} avatarUrl={user.avatarUrl} /><Campaigns /></>;
  },
});

const myCharactersRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: '/characters',
  validateSearch: (search: Record<string, unknown>): { campaign?: string } =>
    (typeof search.campaign === 'string' && search.campaign ? { campaign: search.campaign } : {}),
  component: function MyCharactersScreen() {
    const { user } = authenticatedRoute.useRouteContext();
    const { campaign } = myCharactersRoute.useSearch();
    return <><AccountBar name={user.name} avatarUrl={user.avatarUrl} /><MyCharacters currentUserId={user.id} startFor={campaign} /></>;
  },
});

/** The campaign layout; each screen of the campaign is a child route. */
const campaignRoute = createRoute({
  getParentRoute: () => authenticatedRoute,
  path: '/campaigns/$campaignId',
  component: function CampaignScreen() {
    const { user } = authenticatedRoute.useRouteContext();
    const { campaignId } = campaignRoute.useParams();
    return <CampaignWorkspace key={campaignId} campaignId={campaignId} user={user} />;
  },
});

const campaignOverviewRoute = createRoute({
  getParentRoute: () => campaignRoute,
  path: '/',
  component: function CampaignOverviewScreen() {
    const { campaignId } = campaignRoute.useParams();
    return <CampaignOverview campaignId={campaignId} />;
  },
});

const campaignTableRoute = createRoute({
  getParentRoute: () => campaignRoute,
  path: 'table',
  component: function CampaignTableScreen() {
    const { campaignId } = campaignRoute.useParams();
    return <CampaignTable campaignId={campaignId} />;
  },
});

const campaignPrepRoute = createRoute({
  getParentRoute: () => campaignRoute,
  path: 'prep',
  component: function CampaignPrepScreen() {
    const { campaignId } = campaignRoute.useParams();
    return <CampaignPrep campaignId={campaignId} />;
  },
});

const campaignWorldRoute = createRoute({
  getParentRoute: () => campaignRoute,
  path: 'world',
  validateSearch: (search: Record<string, unknown>): { type?: WorldEntryType; entry?: string; new?: 'journal' } => ({
    ...(isWorldEntryType(search.type) ? { type: search.type } : {}),
    ...(typeof search.entry === 'string' && search.entry ? { entry: search.entry } : {}),
    ...(search.new === 'journal' ? { new: 'journal' as const } : {}),
  }),
  component: function CampaignWorldScreen() {
    const { campaignId } = campaignRoute.useParams();
    const search = campaignWorldRoute.useSearch();
    return <CampaignWorld campaignId={campaignId} initialType={search.type} initialEntryId={search.entry} createJournal={search.new === 'journal'} />;
  },
});

const campaignPlayersRoute = createRoute({
  getParentRoute: () => campaignRoute,
  path: 'players',
  component: function CampaignPlayersScreen() {
    const { campaignId } = campaignRoute.useParams();
    return <CampaignPlayers campaignId={campaignId} />;
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  inviteRoute,
  authenticatedRoute.addChildren([
    campaignsRoute,
    myCharactersRoute,
    campaignRoute.addChildren([campaignOverviewRoute, campaignTableRoute, campaignPrepRoute, campaignWorldRoute, campaignPlayersRoute]),
  ]),
]);

export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    context: { queryClient },
    defaultPreload: 'intent',
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
