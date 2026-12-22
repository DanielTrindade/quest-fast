import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_ONBOARDING,
  applyOnboardingPatch,
  firstSteps,
  normalizeOnboarding,
  parseOnboardingPatch,
  tourDue,
  type OnboardingFacts,
} from './onboarding.ts';

const NOTHING: OnboardingFacts = {
  playerCampaignId: null,
  masterCampaignId: null,
  masterCampaignHasPlayers: false,
  inviteShared: false,
  hasCharacter: false,
  hasRolled: false,
  hasScene: false,
  trainingCompleted: false,
};
const NOW = new Date('2026-11-19T20:00:00.000Z');

test('a patch accepts only known keys with valid values', () => {
  assert.deepEqual(parseOnboardingPatch({ role: 'master' }), { role: 'master' });
  assert.deepEqual(parseOnboardingPatch({ tourCompleted: true, hintSeen: 'table' }), { tourCompleted: true, hintSeen: 'table' });
  assert.equal(parseOnboardingPatch({}), undefined);
  assert.equal(parseOnboardingPatch(null), undefined);
  assert.equal(parseOnboardingPatch([]), undefined);
  assert.equal(parseOnboardingPatch({ role: 'admin' }), undefined);
  assert.equal(parseOnboardingPatch({ tourCompleted: false }), undefined);
  assert.equal(parseOnboardingPatch({ hintSeen: 'map' }), undefined);
  assert.equal(parseOnboardingPatch({ role: 'player', tourCompletedAt: '2020-01-01' }), undefined);
});

test('completing the tour keeps the first date', () => {
  const done = applyOnboardingPatch(INITIAL_ONBOARDING, { tourCompleted: true, role: 'player' }, NOW);
  assert.equal(done.tourCompletedAt, NOW.toISOString());
  assert.equal(done.role, 'player');
  const again = applyOnboardingPatch(done, { tourCompleted: true }, new Date('2027-01-01T00:00:00.000Z'));
  assert.equal(again.tourCompletedAt, NOW.toISOString());
});

test('a hint is recorded once and the original state is not mutated', () => {
  const once = applyOnboardingPatch(INITIAL_ONBOARDING, { hintSeen: 'table' }, NOW);
  const twice = applyOnboardingPatch(once, { hintSeen: 'table' }, NOW);
  assert.deepEqual(twice.hintsSeen, ['table']);
  assert.deepEqual(INITIAL_ONBOARDING.hintsSeen, []);
});

test('restarting the tour brings the hints back and keeps the role', () => {
  const seen = { ...INITIAL_ONBOARDING, role: 'master' as const, tourCompletedAt: NOW.toISOString(), hintsSeen: ['table' as const, 'first-steps' as const] };
  const shared = { ...seen, inviteSharedAt: NOW.toISOString() };
  assert.deepEqual(applyOnboardingPatch(shared, { restartTour: true }, NOW), {
    role: 'master',
    tourCompletedAt: null,
    hintsSeen: [],
    inviteSharedAt: NOW.toISOString(),
    trainingCompletedAt: null,
  });
});

test('each role follows its own path, with training as an optional step', () => {
  assert.deepEqual(firstSteps('player', NOTHING).map((s) => s.id), ['sign-in', 'join', 'character', 'roll', 'train']);
  assert.deepEqual(firstSteps('master', NOTHING).map((s) => s.id), ['sign-in', 'create-campaign', 'invite', 'scene', 'train']);
  assert.deepEqual(firstSteps('both', NOTHING).map((s) => s.id), ['sign-in', 'create-campaign', 'invite', 'character', 'roll', 'train']);
  assert.deepEqual(firstSteps('player', NOTHING).at(-1), { id: 'train', done: false, optional: true });
  assert.deepEqual(firstSteps('player', { ...NOTHING, trainingCompleted: true }).at(-1), { id: 'train', done: true, optional: true });
});

test('signing in is always done, the rest comes from the facts', () => {
  const steps = firstSteps('master', { ...NOTHING, masterCampaignId: 'c1', hasScene: true });
  assert.deepEqual(steps.filter((s) => s.done).map((s) => s.id), ['sign-in', 'create-campaign', 'scene']);
});

test('without a role, a master follows the master path', () => {
  assert.equal(firstSteps(null, NOTHING)[1].id, 'join');
  assert.equal(firstSteps(null, { ...NOTHING, masterCampaignId: 'c1' })[1].id, 'create-campaign');
});

test('the tour opens by itself only for a new account without a table', () => {
  assert.equal(tourDue(INITIAL_ONBOARDING, NOTHING), true);
  assert.equal(tourDue(INITIAL_ONBOARDING, { ...NOTHING, playerCampaignId: 'c1' }), false);
  assert.equal(tourDue(INITIAL_ONBOARDING, { ...NOTHING, masterCampaignId: 'c1' }), false);
  assert.equal(tourDue({ ...INITIAL_ONBOARDING, tourCompletedAt: '2026-12-04T00:00:00.000Z' }, NOTHING), false);
});

test('sending the invite counts when the link is shared, not when a friend joins', () => {
  const master = { ...NOTHING, masterCampaignId: 'c1' };
  const invite = (facts: OnboardingFacts) => firstSteps('master', facts).find((step) => step.id === 'invite')?.done;
  assert.equal(invite(master), false);
  assert.equal(invite({ ...master, inviteShared: true }), true);
  assert.equal(invite({ ...master, masterCampaignHasPlayers: true }), true);
});

test('sharing the invite is recorded once', () => {
  const shared = applyOnboardingPatch(INITIAL_ONBOARDING, { inviteShared: true }, NOW);
  assert.equal(shared.inviteSharedAt, NOW.toISOString());
  assert.equal(applyOnboardingPatch(shared, { inviteShared: true }, new Date('2027-01-01T00:00:00.000Z')).inviteSharedAt, NOW.toISOString());
  assert.deepEqual(parseOnboardingPatch({ inviteShared: true }), { inviteShared: true });
  assert.equal(parseOnboardingPatch({ inviteShared: false }), undefined);
});

test('a row written before a field existed reads with its default', () => {
  assert.deepEqual(normalizeOnboarding({ role: 'player', tourCompletedAt: null, hintsSeen: ['table', 'gone'] }), {
    role: 'player',
    tourCompletedAt: null,
    hintsSeen: ['table'],
    inviteSharedAt: null,
    trainingCompletedAt: null,
  });
  assert.deepEqual(normalizeOnboarding(null), INITIAL_ONBOARDING);
});
