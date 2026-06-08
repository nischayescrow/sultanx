import type { LocalizedTextType } from "../../types/common.type";

export interface PlayerRankDoc {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  reward_id: string;
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerRankFullDoc {
  id: string;
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  reward_id: string;
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
}
