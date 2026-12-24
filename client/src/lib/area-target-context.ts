import { createContext } from 'react';
import type { AreaTargetApplication, AreaTargetReference, AreaTargetScene } from './area-targets';

export type AreaTargetSelection = {
  targetIds: string[];
  applied: AreaTargetApplication | null;
  /** Everyone the last area hit, when over the cap: it outlives manual edits, to choose who stays. */
  hitIds?: readonly string[];
};

/** The selection after a manual edit: the notice goes, and who the area hit stays marked even with no one ticked. */
export function editedSelection(known: AreaTargetSelection | undefined, targetIds: string[]): AreaTargetSelection {
  return { targetIds, applied: null, hitIds: known?.hitIds };
}

/**
 * What the Mesa shares between the map's templates and the attacks in the
 * Ações tab: the last local reference, the projected scene and the chosen
 * targets of each attacker. Without a provider (outside the Mesa) attacks
 * keep their selection locally and offer no area.
 */
export type AreaTargetChannel = {
  /** The last reference drawn locally on the open scene, if any. */
  reference: AreaTargetReference | null;
  rememberReference: (reference: AreaTargetReference) => void;
  /** The open scene as this viewer received it, or null without a map. */
  scene: AreaTargetScene | null;
  /** Chosen target ids and the last area notice by attacker key; a manual edit stays and clears the notice. */
  selections: Readonly<Record<string, AreaTargetSelection>>;
  setSelection: (key: string, targetIds: string[]) => void;
  applyArea: (key: string, targetIds: string[], applied: AreaTargetApplication, hitIds?: readonly string[]) => void;
};

export const AreaTargetContext = createContext<AreaTargetChannel | null>(null);
