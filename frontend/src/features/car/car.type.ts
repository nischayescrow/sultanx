import type { LocalizedTextType } from "../../types/common.type";

export interface EquippedDecal {
  decalAssetId: number;
  location: number;
  radius: number;
  angle: number;
}

export interface CarDoc {
  id: string;
  name: string;
  assetId: number;
  status: number;
  defaultDecalPlacement?: EquippedDecal[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CarFullDoc {
  id: string;
  name: LocalizedTextType;
  assetId: number;
  status: number;
  defaultDecalPlacement?: EquippedDecal[];
  createdAt?: Date;
  updatedAt?: Date;
}
