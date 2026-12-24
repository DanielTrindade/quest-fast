import { useState } from 'react';
import type { RulerPoint, SceneView } from '@quest-fast/shared';
import { useCampaignChannel } from '../../hooks/useCampaignSocket';

/**
 * The ruler on the Mesa (#193): whether it is in hand stays on this screen,
 * and the path goes to the table over the socket while it is measured.
 */
export function useRulerControls(scene: SceneView) {
  const { send, rulers } = useCampaignChannel();
  const [measuring, setMeasuring] = useState(false);
  return {
    measuring,
    setMeasuring,
    previews: rulers,
    /** What the viewer measures, for the table; lost quietly when the socket is down. */
    preview: (points: readonly RulerPoint[] | null, done: boolean) => {
      send({ type: 'ruler.preview', sceneId: scene.id, points: points && [...points], done });
    },
  };
}

export type RulerControls = ReturnType<typeof useRulerControls>;
