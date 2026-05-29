import { ItemRarity, ItemType } from '../schemas/item.schema';

export interface ItemDoc {
  id: string;
  name: string;
  type: ItemType;
  rarity: ItemRarity;
  description: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
