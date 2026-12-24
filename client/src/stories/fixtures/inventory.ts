import type { Coins, InventoryItemView } from '@quest-fast/shared';
import type { GroupInventoryCharacter } from '../../components/GroupInventory';

export const CURRENT_USER_ID = 'daniel';

export const chestCoins: Coins = { cp: 42, sp: 15, ep: 0, gp: 128, pp: 3 };

export const inventoryItems: InventoryItemView[] = [
  { id: 'i1', characterId: null, name: 'Poção de cura', quantity: 3, note: 'Vermelha' },
  { id: 'i2', characterId: null, name: 'Corda de cânhamo', quantity: 1, note: '15 m' },
  { id: 'i3', characterId: 'hazin', name: 'Machado Grande Hetto', quantity: 1, note: 'Pesada, duas mãos' },
  { id: 'i4', characterId: 'lyra', name: 'Amuleto da Saúde', quantity: 1, note: 'Sintonizado' },
];

export const inventoryCharacters: GroupInventoryCharacter[] = [
  { id: 'hazin', name: 'Hazin Dan', ownerId: 'daniel', ownerName: 'Daniel' },
  { id: 'lyra', name: 'Lyra Ventoclaro', ownerId: 'ana', ownerName: 'Ana Beatriz' },
];
