export interface UserDoc {
  id: string;
  playerId: string;
  firstName: string | null;
  lastName: string | null;
  picture: string | null;
  liveStatus: number;
  accStatus: number;
  /** Present only for admin accounts (role = 1). */
  role?: number;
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
