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
