import { ItemType } from '@/modules/reward-item/schemas/reward-item.schema';

export interface UserAchivementsType {
  game_mode: string;
  achievements: {
    id?: string;
    name: string;
    task: string;
    requireAmount: number;
    progress: number;
    reward_id?: string;
    reward_type?: ItemType;
    isCompleted?: boolean;
    completedAt?: Date | null;
  }[];
}

export interface CompletedAchmDoc {
  name: string;
  task: string;
  requireAmount: number;
  reward_id: string;
  reward_type: ItemType;
}
