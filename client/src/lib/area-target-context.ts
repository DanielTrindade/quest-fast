import { createContext } from 'react';
import type { AreaGeometry } from '@quest-fast/shared';
import type { AreaTargetReference, AreaTargetScene } from './area-targets';

/**
 * What the Mesa shares between the map's templates and the attacks in the
 * Ações tab: the last local reference, the projected scene and the chosen
 * targets of each attacker. Without a provider (outside the Mesa) attacks
 * keep their selection locally and offer no area.
 */
export type AreaTargetChannel = {
  /** The last reference drawn locally on the open scene, if any. */
  reference: AreaTargetReference | null;
  rememberReference: (sceneId: string, geometry: AreaGeometry) => void;
  /** The open scene as this viewer received it, or null without a map. */
  scene: AreaTargetScene | null;
  /** Chosen target ids by attacker key; a manual edit stays until a new explicit apply. */
  selections: Readonly<Record<string, string[]>>;
  setSelection: (key: string, targetIds: string[]) => void;
};

export const AreaTargetContext = createContext<AreaTargetChannel | null>(null);
