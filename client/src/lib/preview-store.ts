import { AREA_LIMITS } from '@quest-fast/shared';

/** What every preview drawn live for the table carries over the socket. */
type PreviewMessage = { sceneId: string; by: { userId: string; name: string }; done: boolean };

/** Something another person is drawing, as the map draws it. */
export type Shown<Content> = Content & { userId: string; name: string; sceneId: string; done: boolean };

/** What the map reads to draw the previews of others; the screen feeds it from the socket. */
export type PreviewSource<Content> = {
  /** The previews still standing at local time `now`, on this scene. */
  shown(sceneId: string, now: number): Shown<Content>[];
  /** Whether a preview still stands at `now`: the canvas keeps drawing to drop it on time. */
  animating(now: number): boolean;
  /** Called on every message, so an idle canvas wakes up. */
  subscribe(listener: () => void): () => void;
};

export type PreviewStore<Message, Content> = PreviewSource<Content> & {
  push(message: Message, receivedAt: number): void;
  /** The connection fell: no clear will arrive for what was being drawn. */
  reset(): void;
};

/**
 * Whether a preview still stands at `now`: one let go stays
 * `previewLingerMs`; one still being drawn goes after `previewStaleMs`
 * without news (its author left, or it went under the fog).
 */
export function previewStands(entry: { done: boolean; receivedAt: number }, now: number): boolean {
  const limit = entry.done ? AREA_LIMITS.previewLingerMs : AREA_LIMITS.previewStaleMs;
  return now - entry.receivedAt <= limit;
}

/**
 * One preview per author, outside React: 30 updates a second never re-render.
 * `read` takes what is drawn out of a message; null clears the author's.
 */
export function createPreviewStore<Message extends PreviewMessage, Content extends object>(
  read: (message: Message) => Content | null,
): PreviewStore<Message, Content> {
  const entries = new Map<string, { shown: Shown<Content>; done: boolean; receivedAt: number }>();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    push(message, receivedAt) {
      const { sceneId, done, by: { userId, name } } = message;
      const content = read(message);
      if (content) entries.set(userId, { shown: { ...content, userId, name, sceneId, done }, done, receivedAt });
      else entries.delete(userId);
      notify();
    },
    reset() {
      if (entries.size === 0) return;
      entries.clear();
      notify();
    },
    shown(sceneId, now) {
      const result: Shown<Content>[] = [];
      for (const [userId, entry] of entries) {
        if (!previewStands(entry, now)) entries.delete(userId);
        else if (entry.shown.sceneId === sceneId) result.push(entry.shown);
      }
      return result;
    },
    animating(now) {
      for (const entry of entries.values()) if (previewStands(entry, now)) return true;
      return false;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
