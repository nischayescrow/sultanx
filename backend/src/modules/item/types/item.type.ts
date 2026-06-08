import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { ItemRarity, ItemType } from '../schemas/item.schema';

export interface ItemDoc {
  id: string;
  name: LocalizedTextType;
  type: ItemType;
  rarity: ItemRarity;
  description: LocalizedTextType;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ItemResDoc {
  id: string;
  name: string;
  type: ItemType;
  rarity: ItemRarity;
  description: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
