import { ChallengeMetric, ChallengeStatus } from '../schemas/challenge.schema';

/** Localized client-facing challenge document. */
export type ChallengeResDoc = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  gameMode: string;
  gameModeName?: string;
};

export type ChallengeFindAllResType = {
  data: ChallengeResDoc[];
  total: number;
  page: number;
  limit: number;
};
