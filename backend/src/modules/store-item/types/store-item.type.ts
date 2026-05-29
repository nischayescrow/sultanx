import { Types } from 'mongoose';
import { StoreCurrType, StoreItemType } from '../schemas/store-item.schema';

export interface StoreItemDocType {
  id: string;
  asset_type: StoreItemType;
  item_id?: Types.ObjectId | string;
  currency_name?: string;
  currency_type?: StoreCurrType;
  image_no: number;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
