import type { OnboardingRole } from './onboarding.ts';

export const TRAINING_STEP_IDS = ['roll', 'attack', 'move', 'damage', 'turn'] as const;
export type TrainingStepId = (typeof TRAINING_STEP_IDS)[number];
export type TrainingStep = { id: TrainingStepId; done: boolean };
export type TrainingFacts = Record<TrainingStepId, boolean>;

export const NO_TRAINING_FACTS: TrainingFacts = {
  roll: false,
  attack: false,
  move: false,
  damage: false,
  turn: false,
};

export function trainingStepIds(role: OnboardingRole | null): TrainingStepId[] {
  return role === 'master' || role === 'both' ? [...TRAINING_STEP_IDS] : TRAINING_STEP_IDS.slice(0, 3);
}

export function trainingSteps(role: OnboardingRole | null, facts: TrainingFacts): TrainingStep[] {
  return trainingStepIds(role).map((id) => ({ id, done: facts[id] }));
}

export function trainingComplete(role: OnboardingRole | null, facts: TrainingFacts): boolean {
  return trainingStepIds(role).every((id) => facts[id]);
}

export type TrainingStatus = {
  campaignId: string | null;
  completed: boolean;
  steps: TrainingStep[];
};
