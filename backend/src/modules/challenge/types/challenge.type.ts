import { ChallengeMetric, ChallengeStatus } from '../schemas/challenge.schema';
import { CarGrabStackClientItem } from '../utils/car-grab-stack.util';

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

/** Spawn rules and resolved promo cars for Drift Club car grab. */
export type CarGrabClientConfig = {
  enabled: boolean;
  configVersion: number;
  minPlayers: number;
  everyNthChallenge: number;
  announcementLeadSeconds: number;
  previousWinnerDelaySeconds: number;
  announcementText: string;
  stack: CarGrabStackClientItem[];
};

/** Client GET /challenge/all response — timings from FreeToPlay scoreConfig. */
export type ChallengeFindAllClientRes = {
  duration: number;
  intervalTime: number;
  popUpCountDown: number;
  challenges: ChallengeClientItem[];
  carGrab: CarGrabClientConfig;
};

export type ChallengeFindAllResType = {
  data: ChallengeResDoc[];
  total: number;
  page: number;
  limit: number;
};
