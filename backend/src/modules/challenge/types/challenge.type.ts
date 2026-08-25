import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import {
  ChallengeMetric,
  ChallengeStatus,
} from '../schemas/challenge.schema';

/** English-only list row. */
export type ChallengeDoc = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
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
  createdAt?: Date;
  updatedAt?: Date;
};

/** Full localized document for findById. */
export type ChallengeFullDoc = {
  id: string;
  code: string;
  name: LocalizedText;
  description?: LocalizedText | null;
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
  createdAt?: Date;
  updatedAt?: Date;
};

export type ChallengeFindAllResType = {
  data: ChallengeDoc[];
  total: number;
  page: number;
  limit: number;
};
