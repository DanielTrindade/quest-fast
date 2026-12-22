import type { RulerPoint } from '@quest-fast/shared';
import type { MapView } from './map-view';
import { fitRulerLabel } from './ruler-tool';
import { toScreenPoint } from './token-geometry';

/** Room the label keeps from the canvas's edges, from the point it names, and around its text. */
const EDGE = 6;
const GAP = 12;
const PADDING = 7;
const LABEL_HEIGHT = 24;

/**
 * Draws a measured path over the tokens: a dashed line (it is not part of
 * the scene) with a halo to read over any map, a dot on each corner and the
 * measure beside its end, on a plate that covers the names of the tokens.
 * The viewer's own is amber; another person's is azure and carries their
 * `name`, as with the reference areas.
 */
export function drawRuler(
  context: CanvasRenderingContext2D,
  input: { points: readonly RulerPoint[]; measure: string; name?: string; view: MapView; themed: Element },
) {
  const style = getComputedStyle(input.themed);
  const read = (name: string) => style.getPropertyValue(name).trim();
  const tone = read(input.name === undefined ? '--color-area-amber' : '--color-area-azure');
  const halo = read('--color-surface-secret');
  const points = input.points.map((point) => toScreenPoint(input.view, point));
  const end = points.at(-1);
  if (!end) return;

  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  points.forEach((point, index) => (index === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)));
  context.lineWidth = 7;
  context.strokeStyle = halo;
  context.globalAlpha = 0.7;
  context.stroke();
  context.globalAlpha = 1;
  context.lineWidth = 3;
  context.strokeStyle = tone;
  context.setLineDash([8, 6]);
  context.stroke();
  context.setLineDash([]);

  for (const point of points) {
    context.beginPath();
    context.arc(point.x, point.y, 5, 0, Math.PI * 2);
    context.fillStyle = tone;
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = halo;
    context.stroke();
  }

  context.font = `600 13px ${read('--font-sans') || 'sans-serif'}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  const ratio = window.devicePixelRatio || 1;
  const right = context.canvas.width / ratio - EDGE;
  const widthOf = (text: string) => context.measureText(text).width;
  const label = input.name === undefined
    ? input.measure
    : fitRulerLabel(input.name, input.measure, right - EDGE - PADDING * 2, widthOf);
  const width = widthOf(label) + PADDING * 2;
  // Past the right edge it goes to the other side of the point.
  const beside = end.x + GAP + width > right ? end.x - GAP - width : end.x + GAP;
  const x = Math.max(EDGE, Math.min(beside, right - width));
  context.beginPath();
  context.roundRect(x, end.y - LABEL_HEIGHT / 2, width, LABEL_HEIGHT, 6);
  context.fillStyle = read('--color-surface-raised');
  context.fill();
  context.lineWidth = 1.5;
  context.strokeStyle = tone;
  context.stroke();
  context.fillStyle = read('--color-text-primary');
  context.fillText(label, x + PADDING, end.y);
  context.restore();
}
