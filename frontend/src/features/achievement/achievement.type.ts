export interface PlayerLevelDoc {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  reward_id: string;
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
}
