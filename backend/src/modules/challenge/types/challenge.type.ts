import { ChallengeMetric, ChallengeStatus } from '../schemas/challenge.schema';

/** Localized client-facing challenge document. */
export type ChallengeResDoc = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  gameMode: string;
  gameModeName?: string;
  status: ChallengeStatus;
  metric: ChallengeMetric;
  firstXp: number;
  secondXp: number;
  thirdXp: number;
  metaData: Record<string, any>;
};

export type ChallengeClientItem = {
  code: string;
  name: string;
  /** XP for 1st, 2nd, 3rd place — from firstXp, secondXp, thirdXp. */
  xpByRank: [number, number, number];
};

/** Client GET /challenge/all response — timings from FreeToPlay scoreConfig. */
export type ChallengeFindAllClientRes = {
  duration: number;
  intervalTime: number;
  popUpCountDown: number;
  challenges: ChallengeClientItem[];
};

export type ChallengeFindAllResType = {
  data: ChallengeResDoc[];
  total: number;
  page: number;
  limit: number;
};
