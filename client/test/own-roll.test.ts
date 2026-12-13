import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { INITIAL_ONBOARDING, type FeedResponse, type OnboardingResponse, type RollSessionEvent } from '@quest-fast/shared';
import { landOwnRoll, type MarkStore } from '../src/lib/own-roll.ts';

const CAMPAIGN = 'c1';

function roll(id: string): RollSessionEvent {
  return {
    id,
    campaignId: CAMPAIGN,
    userId: 'u1',
    userName: 'Rafael Costa',
    type: 'roll',
    secret: false,
    payload: { kind: 'roll', expression: '1d20+3', dice: [{ value: 14, sides: 20 }], modifier: 3, total: 17, mode: 'normal', rollKind: 'ability', characterName: 'Kaelen' },
    createdAt: '2026-12-12T00:00:00.000Z',
  };
}

function memory(): MarkStore & { value: string | null } {
  const store = { value: null as string | null, get: () => store.value, set: (id: string) => { store.value = id; } };
  return store;
}

function withOnboarding(rolled: boolean) {
  const queryClient = new QueryClient();
  const data: OnboardingResponse = {
    onboarding: { ...INITIAL_ONBOARDING, role: 'player', tourCompletedAt: '2026-12-12T00:00:00.000Z' },
    steps: [{ id: 'sign-in', done: true }, { id: 'join', done: true }, { id: 'character', done: true }, { id: 'roll', done: rolled }],
    playerCampaignId: CAMPAIGN,
    masterCampaignId: null,
  };
  queryClient.setQueryData(['onboarding'], data);
  return queryClient;
}

test('the roll that completes the first steps is marked and the steps are asked again', () => {
  const queryClient = withOnboarding(false);
  const store = memory();
  landOwnRoll(queryClient, CAMPAIGN, roll('e1'), store);
  assert.equal(store.value, 'e1');
  assert.deepEqual(queryClient.getQueryData<FeedResponse>(['feed', CAMPAIGN])!.events.map((event) => event.id), ['e1']);
  assert.equal(queryClient.getQueryState(['onboarding'])?.isInvalidated, true);
});

test('only the first roll gets the mark', () => {
  const queryClient = withOnboarding(false);
  const store = memory();
  landOwnRoll(queryClient, CAMPAIGN, roll('e1'), store);
  landOwnRoll(queryClient, CAMPAIGN, roll('e2'), store);
  assert.equal(store.value, 'e1');
});

test('once the step is done, later rolls are not marked', () => {
  const queryClient = withOnboarding(true);
  const store = memory();
  landOwnRoll(queryClient, CAMPAIGN, roll('e3'), store);
  assert.equal(store.value, null);
  assert.equal(queryClient.getQueryState(['onboarding'])?.isInvalidated, true);
});
