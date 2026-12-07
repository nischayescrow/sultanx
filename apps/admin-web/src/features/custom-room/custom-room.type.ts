export type MicroChallengeWon = {
  challenge_code: string;
  challenge_position: number;
};

export interface CustomRoomDocType {
  id: string;
  roomId: string;
  roomType: number;
  isPrivateRoom: boolean;
  roomStatus: number;
  startedAt: Date;
  endedAt: Date;
  matchId: string;
  gameModeName: string;
  userId: string;
  firstName: string;
  lastName: string;
  position: number;
  xp: number;
  coins: number;
  driftScore: number;
  finishTimeSec: number;
  stayTop2: boolean;
  photoSnaps: boolean;
  microChlWon: MicroChallengeWon[];
  dnfReason: number;
  topSpeed: number;
  longestDriftTime: number;
  highestSingleDriftScore: number;
  reachedFinal3: boolean;
  settled: boolean;
  settledAt?: Date | null;
  createdAt: Date;
}
