import type { LocalizedTextType } from "../../types/common.type";

export interface AchmDocType {
  id: string;
  name: LocalizedTextType;
  game_mode: string | null;
  requiredTask: LocalizedTextType;
  requiredAmount: number;
  reward_id: string;
  reward_name: string;
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
}
