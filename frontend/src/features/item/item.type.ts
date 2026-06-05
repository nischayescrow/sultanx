import type { LocalizedTextType } from "../../types/common.type";

export interface ItemDoc {
  id: string;
  name: string;
  type: string;
  rarity: string;
  description: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ItemFullDoc {
  id: string;
  name: LocalizedTextType;
  type: string;
  rarity: string;
  description: LocalizedTextType;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
