import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AREA_LIMITS, RULER_LIMITS, type GridSettings, type RulerPoint } from '@quest-fast/shared';
import { toMap, type Point } from '../lib/fog-tool';
import type { MapView, Size } from '../lib/map-view';
import { drawRuler } from '../lib/ruler-draw';
import type { RulerPreviewSource } from '../lib/ruler-preview';
import { describeRuler, extendRuler, rulerPoint, samePath } from '../lib/ruler-tool';
import type { MapOverlay } from './useMapViewport';

/** The path is sent at most this often while it is dragged: the pace of a dragged token. */
const PREVIEW_INTERVAL_MS = 33;
/** Held still it is sent again this often: whoever watches drops a silent one after `AREA_LIMITS.previewStaleMs`. */
const PREVIEW_HEARTBEAT_MS = 500;

/** The viewer's own measure, for the bar over the map. */
export type RulerProgress = {
  /** "8 casas, 12 m". */
  label: string;
  points: number;
  /** The path has every corner it may have. */
  full: boolean;
};

const NO_POINTS: readonly RulerPoint[] = [];

/**
 * The ruler on the map (#193). With it in hand, a press on a square and a
 * drag measure to where the pointer is; letting go keeps the path for a
 * moment, on the viewer's map and on the table's, and a press meanwhile
 * adds a corner to it. After that it is gone on its own, so no ruler is
 * forgotten on the table. The paths others measure are drawn with or
 * without the tool in hand.
 */
export function useRulerLayer(options: {
  /** The ruler is in hand: one finger measures instead of panning. */
  measuring: boolean;
  sceneId: string;
  grid: GridSettings;
  map: Size;
  /** The path being measured, for the table: `null` clears it, `done` lets it go. */
  onPreview?: (points: readonly RulerPoint[] | null, done: boolean) => void;
  previews?: RulerPreviewSource;
  requestDraw: () => void;
  themedRef: RefObject<Element | null>;
}): { overlay: MapOverlay; progress: RulerProgress | null; undo: () => void; clear: () => void; onKeyDown: (key: string) => boolean } {
  const { measuring, sceneId, grid, previews, requestDraw, themedRef } = options;
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  // Another grid counts anew the paths on the map, ours and the others'. The
  // canvas draws on its own when its grid changes, but a draft holds that one still.
  useEffect(() => requestDraw(), [grid, requestDraw]);

  /** The path on the map now, the corners the drag extends, and the path as it was before the press. */
  const path = useRef(NO_POINTS);
  const settled = useRef(NO_POINTS);
  const before = useRef(NO_POINTS);
  const pressed = useRef(false);
  const sentAt = useRef(0);
  const heartbeat = useRef(0);
  const expiry = useRef(0);

  /** The path the bar speaks of; its label is counted as it renders, so a grid saved meanwhile shows at once. */
  const [barPath, setBarPath] = useState(NO_POINTS);
  // Put away, or on another scene, the measure goes (the effect below clears
  // the path), and the bar with it.
  const toolKey = measuring ? `measuring:${sceneId}` : '';
  const [measuredFor, setMeasuredFor] = useState(toolKey);
  if (measuredFor !== toolKey) {
    setMeasuredFor(toolKey);
    setBarPath(NO_POINTS);
  }

  const show = useCallback((points: readonly RulerPoint[]) => {
    path.current = points;
    setBarPath(points);
    requestDraw();
  }, [requestDraw]);

  const stopTimers = useCallback(() => {
    window.clearInterval(heartbeat.current);
    window.clearTimeout(expiry.current);
  }, []);

  const clear = useCallback(() => {
    stopTimers();
    pressed.current = false;
    if (path.current.length > 0) latest.current.onPreview?.(null, false);
    settled.current = NO_POINTS;
    show(NO_POINTS);
  }, [show, stopTimers]);

  /** Lets the path go: it stands a moment more, here and on the table. */
  const rest = useCallback((points: readonly RulerPoint[]) => {
    if (points.length === 0) {
      clear();
      return;
    }
    stopTimers();
    pressed.current = false;
    settled.current = points;
    show(points);
    latest.current.onPreview?.(points, true);
    expiry.current = window.setTimeout(() => {
      settled.current = NO_POINTS;
      show(NO_POINTS);
    }, AREA_LIMITS.previewLingerMs);
  }, [clear, show, stopTimers]);

  // Of the path shown: mid-drag, its last point is the one under the pointer.
  const undo = useCallback(() => rest(path.current.slice(0, -1)), [rest]);

  // Put away, on another scene or unmounted: the path goes, for the table too.
  useEffect(() => () => {
    stopTimers();
    pressed.current = false;
    if (path.current.length > 0) latest.current.onPreview?.(null, false);
    path.current = NO_POINTS;
    settled.current = NO_POINTS;
    requestDraw();
  }, [toolKey, requestDraw, stopTimers]);

  // Others' rulers wake an idle canvas.
  useEffect(() => previews?.subscribe(requestDraw), [previews, requestDraw]);

  const overlay = useMemo<MapOverlay>(() => {
    const aim = (point: Point, view: MapView) => {
      const { grid, map } = latest.current;
      const points = extendRuler(settled.current, rulerPoint(toMap(point, view), grid, map));
      if (samePath(points, path.current)) return;
      show(points);
    };
    const send = () => {
      sentAt.current = performance.now();
      latest.current.onPreview?.(path.current, false);
    };
    return {
      draw(context, view, now) {
        const themed = themedRef.current ?? context.canvas;
        const { grid, sceneId: scene, previews: others } = latest.current;
        const shown = others?.shown(scene, now) ?? [];
        for (const { points, name } of shown) {
          drawRuler(context, { points, measure: describeRuler(points, grid), name, view, themed });
        }
        if (path.current.length > 0) {
          drawRuler(context, { points: path.current, measure: describeRuler(path.current, grid), view, themed });
        }
        // Drawn until the last one goes, to take it off on time.
        return shown.length > 0;
      },
      pointerDown(point, view) {
        if (!latest.current.measuring) return false;
        stopTimers();
        pressed.current = true;
        before.current = settled.current;
        // The first press only says where the path starts.
        if (settled.current.length === 0) {
          const { grid, map } = latest.current;
          settled.current = [rulerPoint(toMap(point, view), grid, map)];
          show(settled.current);
        } else aim(point, view);
        send();
        heartbeat.current = window.setInterval(send, PREVIEW_HEARTBEAT_MS);
        return true;
      },
      pointerMove(point, view) {
        if (!pressed.current) return;
        const last = path.current;
        aim(point, view);
        if (path.current !== last && performance.now() - sentAt.current >= PREVIEW_INTERVAL_MS) send();
      },
      pointerUp(point, view) {
        if (!pressed.current) return;
        aim(point, view);
        rest(path.current);
      },
      cancel() {
        // A second finger moves the map: the path stays as it was before this press.
        if (pressed.current) rest(before.current);
      },
    };
  }, [rest, show, stopTimers, themedRef]);

  /** Keys on the map with the ruler in hand: Esc clears the path, Backspace takes its last corner back. */
  const onKeyDown = useCallback((key: string) => {
    if (!latest.current.measuring || path.current.length === 0) return false;
    if (key === 'Escape') clear();
    else if (key === 'Backspace') undo();
    else return false;
    return true;
  }, [clear, undo]);

  const progress = measuring && barPath.length > 0
    ? { label: describeRuler(barPath, grid), points: barPath.length, full: barPath.length >= RULER_LIMITS.maxPoints }
    : null;
  return { overlay, progress, undo, clear, onKeyDown };
}
