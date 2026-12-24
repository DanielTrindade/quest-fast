import { areaTargets, type AreaGeometry, type AreaTargetCombatant, type AreaTargetsResult, type SceneView } from '@quest-fast/shared';
import { describeGeometry } from './area-tool';
import type { RangeOwner } from './attack-range-context';

/** The last reference template drawn locally; it outlives the 5 s preview. */
export type AreaTargetReference = {
  sceneId: string;
  geometry: AreaGeometry;
  /** The map it was drawn on: a replaced map changes the scale of its origin. */
  mapWidth: number;
  mapHeight: number;
};

export type AreaTargetScene = Pick<SceneView, 'id' | 'grid' | 'mapWidth' | 'mapHeight' | 'tokens' | 'areas'>;

export type AreaTargetApplication = {
  templateName: string;
  /** Visible combatants the area hit, before the cap. */
  total: number;
  /** How many were preselected. */
  selected: number;
};

export type AreaTemplateChoice = {
  id: string;
  kind: 'reference' | 'persistent';
  /** What the picker shows. */
  label: string;
  /** What the area is called in the applied notice. */
  name: string;
  geometry: AreaGeometry;
  anchorTokenId: string | null;
};

/** The templates the attacker may apply: the last local reference and the scene's persistent areas. */
export function areaTemplateChoices(
  scene: Pick<AreaTargetScene, 'id' | 'mapWidth' | 'mapHeight' | 'tokens' | 'areas'>,
  reference: AreaTargetReference | null,
): AreaTemplateChoice[] {
  const choices: AreaTemplateChoice[] = [];
  if (reference?.sceneId === scene.id) {
    const description = describeGeometry(reference.geometry);
    choices.push({
      id: 'reference',
      kind: 'reference',
      label: `${description} — referência recente`,
      name: `Referência recente (${description})`,
      geometry: {
        ...reference.geometry,
        x: reference.geometry.x * (scene.mapWidth / reference.mapWidth),
        y: reference.geometry.y * (scene.mapHeight / reference.mapHeight),
      },
      anchorTokenId: null,
    });
  }
  for (const area of scene.areas) {
    if (area.anchorTokenId && !scene.tokens.some((token) => token.id === area.anchorTokenId)) continue;
    choices.push({
      id: `area:${area.id}`,
      kind: 'persistent',
      label: `${area.name} — ${describeGeometry(area)}`,
      name: area.name,
      geometry: { shape: area.shape, size: area.size, width: area.width, x: area.x, y: area.y, angle: area.angle },
      anchorTokenId: area.anchorTokenId,
    });
  }
  return choices;
}

export function attackerKey(owner: RangeOwner): string {
  return `${owner.characterId ?? ''}|${owner.combatantId ?? ''}`;
}

export function applyAreaTemplate(
  choice: AreaTemplateChoice,
  scene: Pick<AreaTargetScene, 'grid' | 'mapWidth' | 'mapHeight' | 'tokens'>,
  combatants: readonly AreaTargetCombatant[],
  attacker: RangeOwner,
): AreaTargetsResult {
  return areaTargets({
    area: { ...choice.geometry, anchorTokenId: choice.anchorTokenId },
    grid: scene.grid,
    map: { width: scene.mapWidth, height: scene.mapHeight },
    tokens: scene.tokens,
    combatants,
    attacker,
  });
}
