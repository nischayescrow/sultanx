export interface RewardItemDoc {
  id: string;
  name: string;
  type: string;
  rarity: string;
  description: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
