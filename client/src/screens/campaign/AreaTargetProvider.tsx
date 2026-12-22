import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AreaGeometry } from '@quest-fast/shared';
import { AreaTargetContext, type AreaTargetChannel, type AreaTargetSelection } from '../../lib/area-target-context';
import type { AreaTargetApplication, AreaTargetReference, AreaTargetScene } from '../../lib/area-targets';
import { activeSceneQuery } from '../../lib/scene-cache';

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * The Mesa's one area-to-targets channel: the map keeps the last reference
 * template it drew, and the Ações tab applies the reference or a persistent
 * area to the selected attacker's targets. Selection and the area notice live
 * here so every panel showing the same attacker sees the same state.
 */
export function AreaTargetProvider({ campaignId, children }: { campaignId: string; children: ReactNode }) {
  const active = useQuery(activeSceneQuery(campaignId));
  const scene = active.data ?? null;
  const sceneView = useMemo<AreaTargetScene | null>(() => scene && {
    id: scene.id,
    grid: scene.grid,
    mapWidth: scene.mapWidth,
    mapHeight: scene.mapHeight,
    tokens: scene.tokens,
    areas: scene.areas,
  }, [scene]);
  const [reference, setReference] = useState<AreaTargetReference | null>(null);
  const [selections, setSelections] = useState<Readonly<Record<string, AreaTargetSelection>>>({});
  const rememberReference = useCallback((sceneId: string, geometry: AreaGeometry) => {
    setReference({ sceneId, geometry });
  }, []);
  const setSelection = useCallback((key: string, targetIds: string[]) => {
    setSelections((current) => {
      const known = current[key];
      if (known && known.applied === null && sameIds(known.targetIds, targetIds)) return current;
      return { ...current, [key]: { targetIds, applied: null, hitIds: targetIds.length > 0 ? known?.hitIds : undefined } };
    });
  }, []);
  const applyArea = useCallback((key: string, targetIds: string[], applied: AreaTargetApplication, hitIds?: readonly string[]) => {
    setSelections((current) => ({ ...current, [key]: { targetIds, applied, hitIds } }));
  }, []);
  const channel = useMemo<AreaTargetChannel>(() => ({
    reference,
    rememberReference,
    scene: sceneView,
    selections,
    setSelection,
    applyArea,
  }), [reference, rememberReference, sceneView, selections, setSelection, applyArea]);
  return <AreaTargetContext value={channel}>{children}</AreaTargetContext>;
}
