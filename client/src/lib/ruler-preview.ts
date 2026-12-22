import type { RulerPoint, SocketMessage } from '@quest-fast/shared';
import { createPreviewStore, type PreviewSource, type PreviewStore } from './preview-store';

type Previewing = Extract<SocketMessage, { type: 'ruler.previewing' }>;

/** The paths others are measuring with the ruler (#193). */
export type RulerPreviewSource = PreviewSource<{ points: readonly RulerPoint[] }>;
export type RulerPreviewStore = PreviewStore<Previewing, { points: readonly RulerPoint[] }>;

export function createRulerPreviewStore(): RulerPreviewStore {
  return createPreviewStore(({ points }: Previewing) => points && { points });
}
