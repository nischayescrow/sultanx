export interface UserDoc {
  id: string;
  firstName: string | null;
  lastName: string | null;
  picture: string | null;
  avatarId: number;
  liveStatus: number;
  accStatus: number;
  primaryPlatform?: number | null;
  totalCoins: number;
  totalTickets: number;
  totalXp: number;
  totalDriftScore: number;
  rank: number;
  rankText: string;
  level: number;
  tutorialProgress?: number;
  createdAt?: Date;
  updatedAt?: Date;
}
