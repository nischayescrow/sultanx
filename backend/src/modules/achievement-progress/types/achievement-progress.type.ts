export interface UserAchivementsType {
  game_mode: string;
  achievements: {
    id?: string;
    name: string;
    task: string;
    requireAmount: number;
    progress: number;
    isCompleted?: boolean;
    completedAt?: Date | null;
  }[];
}

export interface CompletedAchmDoc {
  name: string;
  task: string;
  requireAmount: number;
  reward_id: string;
}
