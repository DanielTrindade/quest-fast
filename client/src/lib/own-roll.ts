import type { QueryClient } from '@tanstack/react-query';
import type { OnboardingResponse, SessionEvent } from '@quest-fast/shared';
import { mergeFeedEvent } from './feed-cache';

const ONBOARDING = ['onboarding'];
const FIRST_ROLL = 'qf-first-roll';
const listeners = new Set<() => void>();

/** Where the first-roll mark lives: this tab only, and a nicety if storage is blocked. */
export type MarkStore = { get: () => string | null; set: (id: string) => void };

export const tabStore: MarkStore = {
  get: () => { try { return sessionStorage.getItem(FIRST_ROLL); } catch { return null; } },
  set: (id) => { try { sessionStorage.setItem(FIRST_ROLL, id); } catch { /* the roll already counted on the server */ } },
};

export function subscribeFirstRoll(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Every roll the viewer makes lands here, whatever started it: the quick
 * tests, the free dice or the full sheet. The event joins the feed, a roll
 * that arrives while the first steps still wait for one gets the first-roll
 * mark, and the first steps are asked again so the trail moves at once.
 */
export function landOwnRoll(queryClient: QueryClient, campaignId: string, event: SessionEvent, store: MarkStore = tabStore) {
  mergeFeedEvent(queryClient, campaignId, event);
  const data = queryClient.getQueryData<OnboardingResponse>(ONBOARDING);
  const waiting = data?.steps.some((step) => step.id === 'roll' && !step.done) ?? false;
  if (waiting && !store.get()) {
    store.set(event.id);
    listeners.forEach((listener) => listener());
  }
  void queryClient.invalidateQueries({ queryKey: ONBOARDING });
}
