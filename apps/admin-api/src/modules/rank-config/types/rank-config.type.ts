import {
  DriftDuelRankXpConfig,
  EliminationRankXpConfig,
  RankConfigStatus,
  RankDecayConfig,
  RankDemotionConfig,
  RankInputCaps,
  RankLadderTierConfig,
} from '../schemas/rank-config.schema';

export type RankConfigDoc = {
  id: string;
  version: number;
  status: RankConfigStatus;
  ladder: RankLadderTierConfig[];
  demotion: RankDemotionConfig;
  decay: RankDecayConfig;
  driftDuel: DriftDuelRankXpConfig;
  elimination: EliminationRankXpConfig;
  inputCaps: RankInputCaps;
  createdAt?: Date;
  updatedAt?: Date;
};

export type RankConfigFindAllResType = {
  data: RankConfigDoc[];
  total: number;
  page: number;
  limit: number;
};
