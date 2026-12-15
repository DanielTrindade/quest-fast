import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FirstStepId, OnboardingHint, OnboardingRole } from '@quest-fast/shared';
import { FirstSteps } from '../components/FirstSteps';
import { OnboardingWelcome } from '../components/OnboardingWelcome';
import { ScreenHint, type HintStop } from '../components/ScreenHint';
import { useNotify } from '../hooks/use-notify';
import { tourOpen, useOnboarding, useUpdateOnboarding, useWelcomeAsked } from '../hooks/useOnboarding';
import { ApiError, api } from '../lib/api';
import { useCampaignScreen } from './campaign/campaign-screen';

/**
 * Opens the welcome for a new account without a table. Choosing a role or
 * closing it counts as seen, so it never comes back by itself; the account
 * menu brings it back.
 */
export function OnboardingGate() {
  const onboarding = useOnboarding();
  const update = useUpdateOnboarding();
  const navigate = useNavigate();
  const notify = useNotify();
  const welcome = useWelcomeAsked();
  const data = onboarding.data;
  if (!data || (!tourOpen(data) && !welcome.asked)) return null;

  const choose = (role: OnboardingRole) => {
    welcome.close();
    update.mutate({ role, tourCompleted: true });
    void navigate({ to: '/campaigns' });
  };
  return (
    <OnboardingWelcome open pending={update.isPending} onChoose={choose}
      onSkip={() => {
        welcome.close();
        update.mutate({ tourCompleted: true });
        notify({ title: 'Fique à vontade', description: 'Quando você entrar numa mesa, os primeiros passos aparecem nela. O menu da sua conta traz as boas-vindas de volta.' });
      }} />
  );
}

const NOTHING_HERE: FirstStepId[] = [];

/**
 * The first steps as one line, inside a campaign: its home, and the Jogadores
 * screen where a new master lands. The steps lead into this campaign. Once
 * every step is done the line says "Tudo pronto" and leaves by itself.
 */

export function OnboardingTrail({ campaignId, masterOnly = false, here = NOTHING_HERE, className }: {
  campaignId: string;
  /** Shown to the master alone, as on Jogadores. */
  masterOnly?: boolean;
  /** Steps this screen already does: the line explains them instead of offering a button to the same place. */
  here?: FirstStepId[];
  className?: string;
}) {
  const { campaign, isMaster, archived } = useCampaignScreen(campaignId);
  const onboarding = useOnboarding();
  const update = useUpdateOnboarding();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotify();
  const startTraining = useMutation({
    mutationFn: api.startTraining,
    onSuccess: (status) => {
      void queryClient.invalidateQueries({ queryKey: ['training'] });
      if (status.campaignId) {
        void navigate({ to: '/campaigns/$campaignId/table', params: { campaignId: status.campaignId } });
      }
    },
    onError: (error) => {
      notify({ variant: 'error', title: 'Não foi possível abrir a mesa de treino.', description: error instanceof ApiError ? error.message : undefined });
    },
  });
  const data = onboarding.data;
  // An archived campaign is read-only (#197): nothing to start from here.
  const hidden = !campaign.isSuccess || archived || campaign.data?.training === true || (masterOnly && !isMaster);
  if (hidden || !data || tourOpen(data) || data.onboarding.hintsSeen.includes('first-steps')) return null;

  const mastered = isMaster ? campaignId : data.masterCampaignId;
  // A character belongs to a campaign the account plays in; any table works for a roll.
  const played = isMaster ? data.playerCampaignId : campaignId;
  const atTable = played ?? mastered;
  const go = (to: '/campaigns/$campaignId/table' | '/campaigns/$campaignId/players' | '/campaigns/$campaignId/prep', id: string | null) => {
    if (id) void navigate({ to, params: { campaignId: id } });
  };
  function start(id: FirstStepId) {
    // Both start on the campaign list, where its dialogs live.
    if (id === 'join' || id === 'create-campaign') return void navigate({ to: '/campaigns' });
    if (id === 'character') return void navigate({ to: '/characters', search: played ? { campaign: played } : {} });
    if (id === 'roll') return go('/campaigns/$campaignId/table', atTable);
    if (id === 'invite') return go('/campaigns/$campaignId/players', mastered);
    if (id === 'scene') return go('/campaigns/$campaignId/prep', mastered);
    if (id === 'train') return startTraining.mutate();
  }
  return <FirstSteps steps={data.steps} onStart={start} here={here}
    onDismiss={() => update.mutate({ hintSeen: 'first-steps' })} className={className} />;
}

/** A screen's first-visit hint, once the welcome is out of the way. */
export function FirstVisitHint({ hint, title, intro, stops }: {
  hint: OnboardingHint; title: string; intro: string; stops: HintStop[];
}) {
  const onboarding = useOnboarding();
  const update = useUpdateOnboarding();
  const data = onboarding.data;
  if (!data || tourOpen(data) || data.onboarding.hintsSeen.includes(hint)) return null;
  return <ScreenHint title={title} intro={intro} stops={stops} onDone={() => update.mutate({ hintSeen: hint })} />;
}

