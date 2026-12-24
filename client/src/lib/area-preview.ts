import type { AreaGeometry, SocketMessage } from '@quest-fast/shared';
import { createPreviewStore, type PreviewSource, type PreviewStore } from './preview-store';

type Previewing = Extract<SocketMessage, { type: 'area.previewing' }>;

/** The reference areas others are drawing (#113). */
export type AreaPreviewSource = PreviewSource<{ area: AreaGeometry }>;
export type AreaPreviewStore = PreviewStore<Previewing, { area: AreaGeometry }>;

export function createAreaPreviewStore(): AreaPreviewStore {
  return createPreviewStore(({ area }: Previewing) => area && { area });
}
