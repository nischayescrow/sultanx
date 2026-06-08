import type { LocalizedTextType } from "../../types/common.type";

export interface PlayerLevelDoc {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  reward_id: string;
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerLevelFullDoc {
  id: string;
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  reward_id: string;
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
}
