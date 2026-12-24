import { RULER_LIMITS, clampToMap, formatMeters, measureRuler, type GridSettings, type RulerPoint } from '@quest-fast/shared';
import type { Size } from './map-view';

const whole = ({ x, y }: RulerPoint): RulerPoint => ({ x: Math.round(x), y: Math.round(y) });

/**
 * Where the ruler rests for a pointer at `at`: the centre of its square, or
 * the point itself without a grid. In whole pixels, as the path travels, so
 * the viewer and the table measure the same points.
 */
export function rulerPoint(at: RulerPoint, grid: GridSettings, map: Size): RulerPoint {
  // The last pixel, not the edge past it: that one is in a square off the map.
  const right = map.width - 1;
  const bottom = map.height - 1;
  const inside = clampToMap(at.x, at.y, right, bottom);
  if (!grid.enabled) return whole(inside);
  const centre = (value: number, offset: number) => offset + (Math.floor((value - offset) / grid.cellSize) + 0.5) * grid.cellSize;
  // The map may cut its last squares short of their centre.
  return whole(clampToMap(centre(inside.x, grid.offsetX), centre(inside.y, grid.offsetY), right, bottom));
}

/**
 * The path with `at` as its next corner. The same path back when nothing
 * changes: the point is where the path already ends, or it has no room left.
 */
export function extendRuler(points: readonly RulerPoint[], at: RulerPoint): readonly RulerPoint[] {
  const last = points.at(-1);
  if ((last?.x === at.x && last.y === at.y) || points.length >= RULER_LIMITS.maxPoints) return points;
  return [...points, at];
}

export function samePath(a: readonly RulerPoint[], b: readonly RulerPoint[]): boolean {
  return a.length === b.length && a.every((point, index) => point.x === b[index]!.x && point.y === b[index]!.y);
}

/** "8 casas, 12 m": what the table reads of a path. */
export function describeRuler(points: readonly RulerPoint[], grid: GridSettings): string {
  const { squares, meters } = measureRuler(points, grid);
  return `${squares === 1 ? '1 casa' : `${squares} casas`}, ${formatMeters(meters)}`;
}

/**
 * "Bia Souza: 8 casas, 12 m" in at most `room` pixels: a long name is cut,
 * and goes altogether before the measure loses anything.
 */
export function fitRulerLabel(name: string, measure: string, room: number, widthOf: (text: string) => number): string {
  const letters = [...name];
  for (let kept = letters.length; kept > 0; kept -= 1) {
    const shown = kept === letters.length ? name : `${letters.slice(0, kept).join('').trimEnd()}…`;
    const label = `${shown}: ${measure}`;
    if (widthOf(label) <= room) return label;
  }
  return measure;
}
