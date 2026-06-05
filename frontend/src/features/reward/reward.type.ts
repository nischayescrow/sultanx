import type { LocalizedTextType } from "../../types/common.type";

export interface RewardDocType {
  id?: string;
  reward_type: number;
  item_id?: string;
  currency?: {
    name: string;
    type: string;
  };
  image_no: number;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt?: Date | null;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface RewardFullDocType {
  id?: string;
  reward_type: number;
  item_id?: string;
  currency_name: LocalizedTextType;
  currency_type: string;
  image_no: number;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt?: Date | null;
  isActive?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
