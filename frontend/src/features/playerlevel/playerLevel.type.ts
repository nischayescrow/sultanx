import type { LocalizedTextType } from "../../types/common.type";

/** English-only list/search row */
export interface PlayerLevelDoc {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  rewardId: string;
  rewardName?: string;
  quantity?: number;
  status: number;
  createdAt?: string;
  updatedAt?: string;
}

/** Full localized find-by-id doc */
export interface PlayerLevelFullDoc {
  id: string;
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  rewardId: string;
  rewardName?: LocalizedTextType;
  quantity?: number;
  status: number;
  createdAt?: string;
  updatedAt?: string;
}
