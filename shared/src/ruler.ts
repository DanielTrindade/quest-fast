/**
 * The ruler of the map (#193): a path of points whose length reads as the
 * table counts it, in squares of 1.5 m with diagonals at the same cost. It
 * is only shown while someone measures, never saved, and spends no movement.
 */
import type { Role } from './role.ts';
import { isRevealed, type SceneFog } from './fog.ts';
import { SQUARE_METERS, squaresBetween, type SquareGrid } from './turn.ts';

export const RULER_LIMITS = {
  /** Ends and corners. */
  maxPoints: 16,
  /**
   * Coordinates travel as whole pixels up to this, either side of 0: past any
   * map, and short enough for the longest path to fit the socket's 1 KB.
   */
  maxCoordinate: 99_999,
} as const;

/** A point of the ruler's path, in whole map pixels. */
export type RulerPoint = { x: number; y: number };

/** The length of the whole path: each stretch is counted on its own, and they add up. */
export function measureRuler(points: readonly RulerPoint[], grid: SquareGrid): { squares: number; meters: number } {
  let squares = 0;
  for (let index = 1; index < points.length; index += 1) squares += squaresBetween(points[index - 1]!, points[index]!, grid);
  return { squares, meters: squares * SQUARE_METERS };
}

function isCoordinate(value: unknown): value is number {
  return Number.isInteger(value) && Math.abs(value as number) <= RULER_LIMITS.maxCoordinate;
}

/** Reads a path that came over the socket: from 1 to `maxPoints` points in whole pixels; null for anything else. */
export function readRulerPoints(value: unknown): RulerPoint[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > RULER_LIMITS.maxPoints) return null;
  const points: RulerPoint[] = [];
  for (const point of value as unknown[]) {
    if (typeof point !== 'object' || point === null) return null;
    const { x, y } = point as Record<string, unknown>;
    if (!isCoordinate(x) || !isCoordinate(y)) return null;
    points.push({ x, y });
  }
  return points;
}

/**
 * Whether `role` may see someone else's ruler. The table sees every ruler,
 * but the master's with any point under the fog: it would tell where
 * something the players have not found is.
 */
export function isRulerVisible(ruler: { byMaster: boolean; points: readonly RulerPoint[] }, role: Role, fog: SceneFog | null = null): boolean {
  if (role === 'master' || !ruler.byMaster || !fog?.enabled) return true;
  return ruler.points.every((point) => isRevealed(fog.revealed, point.x, point.y));
}
