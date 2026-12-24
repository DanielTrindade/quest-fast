import type { CombatantView, TokenView } from './api.ts';
import { anchorReach, tokenInArea, type AreaGeometry } from './areas.ts';
import type { GridSettings } from './battlefield.ts';
import { COMBAT_LIMITS } from './combat.ts';

/** An area to apply to the targets: a template, or a persistent area following a token. */
export type AreaTargetArea = AreaGeometry & {
  anchorTokenId?: string | null;
};

export type AreaTargetToken = Pick<TokenView, 'id' | 'characterId' | 'combatantId' | 'x' | 'y' | 'size'>;
export type AreaTargetCombatant = Pick<CombatantView, 'id' | 'characterId' | 'defeated'>;
export type AreaTargetAttacker = { characterId?: string | null; combatantId?: string | null } | null;

export type AreaTargetsOptions = {
  area: AreaTargetArea;
  /** The scene as this viewer received it: only the tokens they may see. */
  tokens: readonly AreaTargetToken[];
  /** The encounter as this viewer received it, in queue order: only the combatants they may see. */
  combatants: readonly AreaTargetCombatant[];
  grid: GridSettings;
  map: { width: number; height: number };
  /** Who attacks: excluded, as the server refuses them as their own target. */
  attacker?: AreaTargetAttacker;
  limit?: number;
};

export type AreaTargetsResult = {
  /** The hit combatants' ids, in the order given and capped at `limit`. */
  targetIds: string[];
  /** How many visible eligible combatants the area hits, before the cap. */
  total: number;
  /** Everyone hit, only when the cap left someone out: who attacks may swap them in. */
  hitIds?: string[];
};

function isAttacker(combatant: AreaTargetCombatant, attacker: AreaTargetAttacker | undefined): boolean {
  if (!attacker) return false;
  return (attacker.combatantId != null && combatant.id === attacker.combatantId)
    || (attacker.characterId != null && combatant.characterId === attacker.characterId);
}

function tokenOfCombatant(token: AreaTargetToken, combatant: AreaTargetCombatant): boolean {
  return (combatant.characterId !== null && token.characterId === combatant.characterId)
    || token.combatantId === combatant.id;
}

/**
 * The combatants an area hits, for the TargetPicker's preselection (#196).
 * Uses only the projected scene and encounter: a token the viewer does not
 * receive (hidden, under the fog) takes no part and is never counted. Allies
 * count; the attacker and defeated creatures do not, while a character at 0
 * hit points still does. Duplicate tokens or combatants are counted once, in
 * the order given (initiative order), and the result is capped at `limit`,
 * with `total` carrying how many visible combatants were hit.
 */
export function areaTargets({
  area,
  tokens,
  combatants,
  grid,
  map,
  attacker,
  limit = COMBAT_LIMITS.attackTargets,
}: AreaTargetsOptions): AreaTargetsResult {
  if (!grid.enabled) return { targetIds: [], total: 0 };
  // Occupancy snaps edge tokens to the last square; off-map centres must not be snapped back in.
  const sceneTokens = tokens.filter(({ x, y }) => x >= 0 && x <= map.width && y >= 0 && y <= map.height);
  const anchor = area.anchorTokenId ? sceneTokens.find((token) => token.id === area.anchorTokenId) : undefined;
  if (area.anchorTokenId && !anchor) return { targetIds: [], total: 0 };
  const geometry: AreaGeometry = {
    shape: area.shape,
    size: area.size,
    width: area.width,
    x: anchor ? anchor.x : area.x,
    y: anchor ? anchor.y : area.y,
    angle: area.angle,
  };
  const reach = anchor ? anchorReach(anchor.size) : 0;
  const hitTokens = sceneTokens.filter((token) => tokenInArea(token, geometry, grid, map, reach));
  const seen = new Set<string>();
  const hits: string[] = [];
  for (const combatant of combatants) {
    if (combatant.defeated || isAttacker(combatant, attacker) || seen.has(combatant.id)) continue;
    if (!hitTokens.some((token) => tokenOfCombatant(token, combatant))) continue;
    seen.add(combatant.id);
    hits.push(combatant.id);
  }
  const targetIds = hits.slice(0, Math.max(0, limit));
  return { targetIds, total: hits.length, ...(hits.length > targetIds.length ? { hitIds: hits } : {}) };
}
