import type { SceneSummary } from '@quest-fast/shared';

export type PrepTask = 'send-map' | 'open-scene' | null;

/**
 * The Preparo's task comes from the campaign's own scenes, not from the trail
 * of the role picked at the welcome: whoever runs this table and has no scene
 * yet is asked for the first map, whether they chose "Vou mestrar" or "Os
 * dois". With a scene and none open, the task is opening it at the session.
 * Nothing while the scenes load, or once the account put the tasks aside.
 */
export function prepTask({ writes, guiding, scenes }: { writes: boolean; guiding: boolean; scenes: SceneSummary[] | undefined }): PrepTask {
  if (!writes || !guiding || scenes === undefined) return null;
  if (scenes.length === 0) return 'send-map';
  return scenes.some((scene) => scene.active) ? null : 'open-scene';
}
