import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CoinDelta,
  InventoryItemFields,
  InventoryItemPatch,
  InventoryTransferInput,
} from '@quest-fast/shared';
import { GroupInventory } from '../../components/GroupInventory';
import { Skeleton } from '../../components/Skeleton';
import { Surface } from '../../components/Surface';
import { Button } from '../../components/ui/button';
import { api } from '../../lib/api';
import { inventoryKey } from '../../lib/inventory-cache';
import { CampaignPage } from './CampaignPage';
import { errorMessage, useCampaignScreen } from './campaign-screen';

type InventoryAction =
  | { type: 'create'; item: InventoryItemFields }
  | { type: 'update'; itemId: string; patch: InventoryItemPatch }
  | { type: 'delete'; itemId: string }
  | { type: 'coins'; delta: CoinDelta }
  | { type: 'transfer'; transfer: InventoryTransferInput };

/**
 * The campaign's group inventory: the chest every member edits, and the
 * items and coins on each character. Only the owner moves to or from a sheet.
 */
export function CampaignInventory({ campaignId }: { campaignId: string }) {
  const { campaign, archived, currentUserId } = useCampaignScreen(campaignId);
  const queryClient = useQueryClient();
  const inventory = useQuery({
    queryKey: inventoryKey(campaignId),
    queryFn: () => api.inventory(campaignId),
  });
  const characters = useQuery({
    queryKey: ['characters', campaignId],
    queryFn: () => api.characters(campaignId),
  });
  const action = useMutation({
    mutationFn: async (next: InventoryAction): Promise<void> => {
      switch (next.type) {
        case 'create':
          await api.createInventoryItem(campaignId, next.item);
          return;
        case 'update':
          await api.updateInventoryItem(campaignId, next.itemId, next.patch);
          return;
        case 'delete':
          await api.deleteInventoryItem(campaignId, next.itemId);
          return;
        case 'coins':
          await api.adjustInventoryCoins(campaignId, { delta: next.delta });
          return;
        case 'transfer':
          await api.transferInventory(campaignId, next.transfer);
          return;
      }
    },
    // A refusal means this screen was behind: it reads again too.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKey(campaignId) });
      void queryClient.invalidateQueries({ queryKey: ['character', campaignId] });
      void queryClient.invalidateQueries({ queryKey: ['characters', campaignId] });
      void queryClient.invalidateQueries({ queryKey: ['my-characters'] });
    },
  });

  const loading = inventory.isPending || characters.isPending;
  const failure = inventory.isError ? inventory.error : characters.isError ? characters.error : null;
  const retry = () => {
    void inventory.refetch();
    void characters.refetch();
  };

  return (
    <CampaignPage campaign={campaign} title="Inventário">
      {loading ? (
        <Skeleton shape="panel" label="Carregando o inventário do grupo" />
      ) : failure || !inventory.data || !characters.data ? (
        <Surface className="grid justify-items-start gap-3">
          <p role="alert" className="m-0 text-body text-danger-text">
            {failure ? errorMessage(failure) : 'Não foi possível carregar o inventário do grupo.'}
          </p>
          <Button variant="secondary" onClick={retry}>Tentar novamente</Button>
        </Surface>
      ) : (
        <GroupInventory
          coins={inventory.data.inventory.coins}
          items={inventory.data.inventory.items}
          characters={characters.data.characters.map(({ id, name, ownerId, ownerName }) => ({ id, name, ownerId, ownerName }))}
          currentUserId={currentUserId}
          archived={archived}
          pending={action.isPending}
          error={action.isError ? errorMessage(action.error) : null}
          onCreateItem={(item, onSuccess) => action.mutate({ type: 'create', item }, { onSuccess })}
          onUpdateItem={(itemId, patch, onSuccess) => action.mutate({ type: 'update', itemId, patch }, { onSuccess })}
          onDeleteItem={(itemId) => action.mutate({ type: 'delete', itemId })}
          onAdjustCoins={(delta, onSuccess) => action.mutate({ type: 'coins', delta }, { onSuccess })}
          onTransfer={(transfer, onSuccess) => action.mutate({ type: 'transfer', transfer }, { onSuccess })}
        />
      )}
    </CampaignPage>
  );
}
