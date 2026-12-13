import { useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { applyOnboardingPatch, tourDue, type FirstStepId, type OnboardingHint, type OnboardingPatch, type OnboardingResponse } from '@quest-fast/shared';
import { api } from '../lib/api';

const KEY = ['onboarding'];

/** The hints and the first steps wait while the welcome tour is open. */
export function tourOpen(data: OnboardingResponse) {
  return tourDue(data.onboarding, data);
}

export function useOnboarding() {
  return useQuery({ queryKey: KEY, queryFn: api.onboarding });
}

/**
 * The change shows before the answer (a hint closes, the tour leaves) and the
 * server's answer then brings the steps it recomputed.
 */
export function useUpdateOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: OnboardingPatch) => api.updateOnboarding(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: KEY });
      const previous = queryClient.getQueryData<OnboardingResponse>(KEY);
      if (previous) {
        queryClient.setQueryData<OnboardingResponse>(KEY, {
          ...previous,
          onboarding: applyOnboardingPatch(previous.onboarding, patch, new Date()),
        });
      }
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) queryClient.setQueryData(KEY, context.previous);
    },
    onSuccess: (data) => queryClient.setQueryData(KEY, data),
  });
}

/**
 * After something that may complete a first step (a roll, a campaign, a
 * character, a scene), the trail asks the server again: progress is the
 * server's, and it shows right away instead of on the next visit.
 */
export function refreshOnboarding(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: KEY });
}

const FIRST_ROLL = 'qf-first-roll';
const firstRollListeners = new Set<() => void>();

function readFirstRoll(): string | null {
  try { return sessionStorage.getItem(FIRST_ROLL); } catch { return null; }
}

/**
 * A roll that lands while the trail still waits for the first one is marked
 * in the feed. The mark lives in this tab only: the server keeps the fact,
 * and the moment is for whoever just rolled.
 */
export function noteRoll(queryClient: QueryClient, eventId: string) {
  const data = queryClient.getQueryData<OnboardingResponse>(KEY);
  const waiting = data?.steps.some((step) => step.id === 'roll' && !step.done) ?? false;
  if (waiting && !readFirstRoll()) {
    try { sessionStorage.setItem(FIRST_ROLL, eventId); } catch { /* the mark is a nicety; the roll already counted */ }
    firstRollListeners.forEach((listener) => listener());
  }
  refreshOnboarding(queryClient);
}

export function useFirstRollId() {
  return useSyncExternalStore(
    (listener) => { firstRollListeners.add(listener); return () => { firstRollListeners.delete(listener); }; },
    readFirstRoll,
    () => null,
  );
}

let welcomeAsked = false;
const welcomeListeners = new Set<() => void>();

function askWelcome(asked: boolean) {
  welcomeAsked = asked;
  welcomeListeners.forEach((listener) => listener());
}

/** The welcome opened from the menu, which also works for an account that already has a table. */
export function useWelcomeAsked() {
  const asked = useSyncExternalStore(
    (listener) => { welcomeListeners.add(listener); return () => { welcomeListeners.delete(listener); }; },
    () => welcomeAsked,
    () => false,
  );
  return { asked, close: () => askWelcome(false) };
}

/** The menu item that brings the welcome, the tasks and the screen hints back. */
export function useShowTour() {
  const update = useUpdateOnboarding();
  return () => {
    askWelcome(true);
    update.mutate({ restartTour: true });
  };
}

/**
 * Whether a screen's task should show: the welcome is closed, the step it
 * leads to is still open, and the account did not put it aside.
 */
export function useTask(step: FirstStepId, hint: OnboardingHint) {
  const onboarding = useOnboarding();
  const update = useUpdateOnboarding();
  const data = onboarding.data;
  const pending = data?.steps.some((item) => item.id === step && !item.done) ?? false;
  const show = data !== undefined && !tourOpen(data) && pending && !data.onboarding.hintsSeen.includes(hint);
  return { show, dismiss: () => update.mutate({ hintSeen: hint }) };
}

/** Sharing the invite completes "Enviar o convite"; asked once, not on every copy. */
export function useNoteInviteShared() {
  const onboarding = useOnboarding();
  const update = useUpdateOnboarding();
  return () => {
    if (onboarding.data && !onboarding.data.onboarding.inviteSharedAt) update.mutate({ inviteShared: true });
  };
}
