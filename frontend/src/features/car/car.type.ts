import type { LocalizedTextType } from "../../types/common.type";

export interface CarDoc {
  id: string;
  name: string;
  topSpeed: number;
  breaking: number;
  fuel: number;
  unlockedAtLevel: number;
  assetId: number;
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CarFullDoc {
  id: string;
  name: LocalizedTextType;
  topSpeed: number;
  breaking: number;
  fuel: number;
  unlockedAtLevel: number;
  assetId: number;
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
}
