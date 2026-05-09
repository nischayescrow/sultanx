import { ItemRarity, ItemType } from '../schemas/reward-item.schema';

export interface RewardItemDoc {
  id: string;
  name: string;
  type: ItemType;
  rarity: ItemRarity;
  description: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
