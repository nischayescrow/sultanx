import type { LocalizedTextType } from "../../types/common.type";

/** English-only list/search row */
export interface PlayerRankDoc {
  id: string;
  rank: number;
  displayName: string;
  rewardId: string;
  rewardName?: string;
  quantity?: number;
  status: number;
  createdAt?: string;
  updatedAt?: string;
}

/** Full localized find-by-id doc */
export interface PlayerRankFullDoc {
  id: string;
  rank: number;
  displayName: LocalizedTextType;
  rewardId: string;
  rewardName?: LocalizedTextType;
  quantity?: number;
  status: number;
  createdAt?: string;
  updatedAt?: string;
}
