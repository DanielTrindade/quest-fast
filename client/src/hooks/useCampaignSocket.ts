import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ClientSocketMessage } from '@quest-fast/shared';
import { createAreaPreviewStore, type AreaPreviewSource } from '../lib/area-preview';
import { campaignSocketUrl, openCampaignSocket, type CampaignSocket, type SocketStatus } from '../lib/campaign-socket';
import { chatKey, mergeChatMessage, removeChatMessage } from '../lib/chat-cache';
import { mergeEncounter, removeEncounter } from '../lib/combat-cache';
import { mergeFeedEvent } from '../lib/feed-cache';
import { inventoryKey } from '../lib/inventory-cache';
import { createRulerPreviewStore, type RulerPreviewSource } from '../lib/ruler-preview';
import { closeScene, mergeScene, scenesKey } from '../lib/scene-cache';
import { createMotionStore, type TokenMotionSource } from '../lib/token-motion';
import { worldEntryKey, worldKey } from '../lib/world-cache';

export type { SocketStatus } from '../lib/campaign-socket';

/**
 * The campaign layout owns the one socket, so every screen stays live; the
 * screens that show the connection read its status from here.
 */
export const CampaignSocketStatus = createContext<SocketStatus>('connecting');

export function useCampaignSocketStatus(): SocketStatus {
  return useContext(CampaignSocketStatus);
}

/**
 * What the map needs of the socket: sending the position of the token being
 * dragged, and where the tokens others drag are. Outside the Query cache, so
 * 30 moves a second never re-render a screen.
 */
export type CampaignChannel = {
  /** False when the socket is down: the move is lost, the drop still goes by REST. */
  send: (message: ClientSocketMessage) => boolean;
  motion: TokenMotionSource;
  /** The reference areas others are drawing (#113). */
  previews: AreaPreviewSource;
  /** The paths others are measuring with the ruler (#193). */
  rulers: RulerPreviewSource;
};

const offline: CampaignChannel = {
  send: () => false, motion: createMotionStore(), previews: createAreaPreviewStore(), rulers: createRulerPreviewStore(),
};

export const CampaignSocketChannel = createContext<CampaignChannel>(offline);

export function useCampaignChannel(): CampaignChannel {
  return useContext(CampaignSocketChannel);
}

/**
 * Connects to the campaign room and merges pushed events into the feed cache,
 * encounter updates into the combat cache, scene updates into the scenes and
 * chat lines into the chat.
 * Only while `enabled`: the layout passes whether the campaign answered, so a
 * campaign that is missing or not the viewer's never opens a socket that would
 * retry forever behind the error.
 * On a lost connection the feed is refetched from the server once the socket
 * is back: pushed events are a hint, never the source of truth.
 */
export function useCampaignSocket(campaignId: string, enabled: boolean): { status: SocketStatus; channel: CampaignChannel } {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const socket = useRef<CampaignSocket | null>(null);
  // One store per campaign: another campaign's drags never show here.
  const motion = useMemo(() => {
    void campaignId;
    return createMotionStore();
  }, [campaignId]);
  const previews = useMemo(() => {
    void campaignId;
    return createAreaPreviewStore();
  }, [campaignId]);
  const rulers = useMemo(() => {
    void campaignId;
    return createRulerPreviewStore();
  }, [campaignId]);
  const channel = useMemo<CampaignChannel>(() => ({
    send: (message) => socket.current?.send(message) ?? false,
    motion,
    previews,
    rulers,
  }), [motion, previews, rulers]);

  useEffect(() => {
    if (!enabled) return undefined;
    const opened = openCampaignSocket(campaignSocketUrl(campaignId), {
      onStatus: (next) => {
        // Drags others were making stop where the scene says: no more moves arrive.
        if (next === 'disconnected') {
          motion.reset();
          // No clear will arrive for the areas others were drawing, nor for their rulers.
          previews.reset();
          rulers.reset();
        }
        setStatus(next);
      },
      onReconnected: () => {
        queryClient.invalidateQueries({ queryKey: ['feed', campaignId] });
        // Chat lines and removals missed while offline are not replayed either.
        queryClient.invalidateQueries({ queryKey: chatKey(campaignId) });
        // Combat updates missed while offline are not replayed either.
        queryClient.invalidateQueries({ queryKey: ['encounters', campaignId] });
        queryClient.invalidateQueries({ queryKey: ['encounter', campaignId] });
        // A fight changes the sheets too, and those changes were missed with it.
        queryClient.invalidateQueries({ queryKey: ['characters', campaignId] });
        queryClient.invalidateQueries({ queryKey: ['character', campaignId] });
        // The map may have opened, closed or changed meanwhile.
        queryClient.invalidateQueries({ queryKey: scenesKey(campaignId) });
        // An entry may have been written, revealed or hidden meanwhile.
        queryClient.invalidateQueries({ queryKey: worldKey(campaignId) });
        queryClient.invalidateQueries({ queryKey: worldEntryKey(campaignId) });
        // The chest or a sheet's items and coins may have changed meanwhile.
        queryClient.invalidateQueries({ queryKey: inventoryKey(campaignId) });
        // The campaign may have been archived or reopened meanwhile (#197).
        queryClient.invalidateQueries({ queryKey: ['campaign', campaignId] });
        queryClient.invalidateQueries({ queryKey: ['campaigns'] });
        queryClient.invalidateQueries({ queryKey: ['my-characters'] });
      },
      // Asking again turns the lost membership into the campaign's 404, which
      // the screen shows; that also switches this socket off.
      onRevoked: () => queryClient.invalidateQueries({ queryKey: ['campaign', campaignId] }),
      onMessage: (message) => {
        if (message.type === 'combat.updated') mergeEncounter(queryClient, campaignId, message.encounter);
        else if (message.type === 'combat.deleted') removeEncounter(queryClient, campaignId, message.encounterId);
        else if (message.type === 'session.event') mergeFeedEvent(queryClient, campaignId, message.event);
        else if (message.type === 'scene.updated') {
          // A token no one is moving rests where the scene says: its drag is over.
          for (const token of message.scene.tokens) if (!token.movingBy) motion.clear(token.id);
          mergeScene(queryClient, campaignId, message.scene);
        } else if (message.type === 'scene.closed') closeScene(queryClient, campaignId, message.sceneId);
        else if (message.type === 'token.moving') motion.push(message, performance.now());
        else if (message.type === 'area.previewing') previews.push(message, performance.now());
        else if (message.type === 'ruler.previewing') rulers.push(message, performance.now());
        else if (message.type === 'chat.message') mergeChatMessage(queryClient, campaignId, message.message);
        else if (message.type === 'chat.removed') removeChatMessage(queryClient, campaignId, message.messageId);
        else if (message.type === 'characters.changed') {
          // Only a hint: the roster, the open sheets and the gallery ask again.
          void queryClient.invalidateQueries({ queryKey: ['characters', campaignId] });
          void queryClient.invalidateQueries({ queryKey: ['character', campaignId] });
          void queryClient.invalidateQueries({ queryKey: ['my-characters'] });
        } else if (message.type === 'campaign.changed') {
          // Archived or reopened: every screen reads whether it may write from these.
          void queryClient.invalidateQueries({ queryKey: ['campaign', campaignId] });
          void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
          void queryClient.invalidateQueries({ queryKey: ['my-characters'] });
        } else if (message.type === 'world.changed') {
          // Only a hint: the server filters what each one reads when asked again.
          void queryClient.invalidateQueries({ queryKey: worldKey(campaignId) });
          void queryClient.invalidateQueries({ queryKey: worldEntryKey(campaignId) });
        } else if (message.type === 'inventory.changed') {
          // Only a hint: every member reads the same chest, and a transfer changes a sheet too.
          void queryClient.invalidateQueries({ queryKey: inventoryKey(campaignId) });
          void queryClient.invalidateQueries({ queryKey: ['character', campaignId] });
          void queryClient.invalidateQueries({ queryKey: ['characters', campaignId] });
          void queryClient.invalidateQueries({ queryKey: ['my-characters'] });
        }
      },
    });
    socket.current = opened;
    return () => {
      socket.current = null;
      opened.close();
    };
  }, [campaignId, enabled, queryClient, motion, previews, rulers]);

  // While the campaign is still loading the screens show "connecting"; when it
  // failed, the error replaces them and the status is never read.
  return { status: enabled ? status : 'connecting', channel };
}
