import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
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
  duration: number;
  intervalTime: number;
  metaData: Record<string, any>;
};

export type ChallengeClientResDoc = {
  code: string;
  duration: number;
  intervalTime: number;
  name: string;
};

export type ChallengeFindAllResType = {
  data: ChallengeResDoc[];
  total: number;
  page: number;
  limit: number;
};
