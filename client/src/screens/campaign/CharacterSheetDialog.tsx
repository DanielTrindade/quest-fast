import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CharacterSheet, CharacterStateInput, Coins, InventoryTransferInput, LinkedRollRequest, RollPayload } from '@quest-fast/shared';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Skeleton } from '../../components/Skeleton';
import { ApiError, api } from '../../lib/api';
import { inventoryKey } from '../../lib/inventory-cache';
import { useRollBonus } from '../../lib/roll-bonus-context';
import { TableRollBonusBar } from './RollBonusProvider';
import { CharacterSheetView, type SheetContext } from './CharacterSheetView';
import { dialogSheet, stack } from '../../components/layout-styles';
import { landOwnRoll } from '../../lib/own-roll';

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Algo deu errado. Tente novamente.';
}

/** In an archived campaign every sheet is only read, wherever it opens (#197). */
function useSheetContext(campaignId: string, requested: SheetContext, open: boolean): SheetContext {
  const campaign = useQuery({ queryKey: ['campaign', campaignId], queryFn: () => api.campaign(campaignId), enabled: open });
  return campaign.data?.archivedAt ? 'read' : requested;
}

function itemTransfer(characterId: string, itemId: string, quantity: number, direction: 'toCharacter' | 'toChest'): InventoryTransferInput {
  if (direction === 'toChest') return { kind: 'item', itemId, quantity, direction };
  return { kind: 'item', itemId, quantity, direction, characterId };
}

function transferItemHandler(enabled: boolean, characterId: string, mutate: (input: InventoryTransferInput) => void) {
  if (!enabled) return undefined;
  return (itemId: string, quantity: number, direction: 'toCharacter' | 'toChest') =>
    mutate(itemTransfer(characterId, itemId, quantity, direction));
}

function transferCoinsHandler(enabled: boolean, characterId: string, mutate: (input: InventoryTransferInput) => void) {
  if (!enabled) return undefined;
  return (direction: 'toCharacter' | 'toChest', coins: Partial<Coins>) =>
    mutate({ kind: 'coins', direction, characterId, coins });
}

function inventoryErrorOf(inventory: { isError: boolean; error: unknown }, transfer: { isError: boolean; error: unknown }) {
  if (inventory.isError) return errorMessage(inventory.error);
  if (transfer.isError) return errorMessage(transfer.error);
  return null;
}

function errorText(isError: boolean, error: unknown) {
  return isError ? errorMessage(error) : null;
}

function stateChangeHandler(isOwner: boolean, mutate: (state: CharacterStateInput) => void) {
  if (!isOwner) return undefined;
  return (state: CharacterStateInput) => mutate(state);
}

function editHandler(onEdit: ((sheet: CharacterSheet) => void) | undefined, character: CharacterSheet) {
  if (!onEdit) return undefined;
  return () => onEdit(character);
}

function showBonusBar(character: CharacterSheet | undefined, isOwner: boolean, context: SheetContext) {
  return Boolean(character && isOwner && context === 'table');
}

function sheetTitle(character: CharacterSheet | undefined) {
  return character ? character.name : 'Ficha';
}

function sheetDescription(character: CharacterSheet | undefined) {
  if (!character) return 'Carregando ficha…';
  return `${character.race} · ${character.class} · nível ${character.level}`;
}

function canTransferToSheet(isOwner: boolean, context: SheetContext) {
  return isOwner && context === 'table';
}

export function CharacterSheetDialog({
  campaignId,
  characterId,
  currentUserId,
  isMaster,
  context: requested = 'table',
  open,
  onOpenChange,
  onEdit,
  onDeleted,
}: {
  campaignId: string;
  characterId: string;
  currentUserId: string;
  isMaster: boolean;
  context?: SheetContext;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: (sheet: CharacterSheet) => void;
  onDeleted: () => void;
}) {
  const [lastRoll, setLastRoll] = useState<RollPayload | null>(null);
  // The confirmation lives inside the sheet instead of a second dialog: a
  // destructive step should not stack another layer over what it destroys.
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const sheet = useQuery({
    queryKey: ['character', campaignId, characterId],
    queryFn: () => api.character(campaignId, characterId),
    enabled: open,
  });
  const character = sheet.data?.character;
  const context = useSheetContext(campaignId, requested, open);
  const inventory = useQuery({
    queryKey: inventoryKey(campaignId),
    queryFn: () => api.inventory(campaignId),
    enabled: open,
  });

  const queryClient = useQueryClient();
  // At the Mesa, the modifiers in the bar go with the sheet's rolls too.
  const bonus = useRollBonus();
  const roll = useMutation({
    mutationFn: (request: LinkedRollRequest) => api.characterRoll(campaignId, characterId, bonus ? { ...request, bonus } : request),
    onSuccess: (response) => {
      setLastRoll(response.event.payload);
      // The roll belongs to the session feed for the whole table; merging it
      // here shows the roller's own event even before the socket push lands.
      landOwnRoll(queryClient, campaignId, response.event);
    },
  });
  // Play state saves on its own route; the answer is the whole sheet, and the
  // roster shows current hit points, so it refreshes too.
  const changeState = useMutation({
    mutationFn: (state: CharacterStateInput) => api.updateCharacterState(campaignId, characterId, state),
    onSuccess: (response) => {
      queryClient.setQueryData(['character', campaignId, characterId], response);
      queryClient.invalidateQueries({ queryKey: ['characters', campaignId] });
      queryClient.invalidateQueries({ queryKey: ['my-characters'] });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteCharacter(campaignId, characterId),
    onSuccess: () => {
      onOpenChange(false);
      onDeleted();
    },
  });
  const transfer = useMutation({
    mutationFn: (input: InventoryTransferInput) => api.transferInventory(campaignId, input),
    onSuccess: (response) => {
      queryClient.setQueryData(inventoryKey(campaignId), response);
      void queryClient.invalidateQueries({ queryKey: ['character', campaignId, characterId] });
      void queryClient.invalidateQueries({ queryKey: ['characters', campaignId] });
      void queryClient.invalidateQueries({ queryKey: ['my-characters'] });
    },
  });

  const isOwner = character?.ownerId === currentUserId;
  const canTransfer = canTransferToSheet(isOwner, context);

  return (
    <Dialog
      className={dialogSheet}
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setLastRoll(null);
          setConfirmingDelete(false);
          roll.reset();
          changeState.reset();
          remove.reset();
          transfer.reset();
        }
      }}
      title={sheetTitle(character)}
      description={sheetDescription(character)}
    >
      {sheet.isPending && (
        <div className={stack} aria-busy="true" aria-label="Carregando ficha">
          <Skeleton shape="line" width="60%" />
          <Skeleton shape="panel" />
          <Skeleton shape="panel" />
        </div>
      )}

      {sheet.isError && (
        <div className={stack}>
          <p role="alert" className="text-body text-danger-text">
            {errorMessage(sheet.error)}
          </p>
          <div>
            <Button variant="secondary" onClick={() => sheet.refetch()}>
              Tentar novamente
            </Button>
          </div>
        </div>
      )}

      {showBonusBar(character, isOwner, context) && <TableRollBonusBar />}
      {character && (
        <CharacterSheetView
          character={character}
          isOwner={isOwner}
          canDelete={isOwner || isMaster}
          context={context}
          rolling={roll.isPending}
          rollError={errorText(roll.isError, roll.error)}
          lastRoll={lastRoll}
          stateSaving={changeState.isPending}
          stateError={errorText(changeState.isError, changeState.error)}
          onStateChange={stateChangeHandler(isOwner, changeState.mutate)}
          confirmingDelete={confirmingDelete}
          deleting={remove.isPending}
          deleteError={errorText(remove.isError, remove.error)}
          inventory={inventory.data?.inventory}
          inventoryLoading={inventory.isPending}
          inventorySaving={transfer.isPending}
          inventoryError={inventoryErrorOf(inventory, transfer)}
          onTransferItem={transferItemHandler(canTransfer, characterId, transfer.mutate)}
          onTransferCoins={transferCoinsHandler(canTransfer, characterId, transfer.mutate)}
          onRoll={roll.mutate}
          onEdit={editHandler(onEdit, character)}
          onAskDelete={() => setConfirmingDelete(true)}
          onCancelDelete={() => setConfirmingDelete(false)}
          onConfirmDelete={() => remove.mutate()}
        />
      )}
    </Dialog>
  );
}
