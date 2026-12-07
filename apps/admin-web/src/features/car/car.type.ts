import type { LocalizedTextType } from "../../types/common.type";

/** 0=Front, 1=Rear, 2=Left, 3=Right, 4=Top */
export type DecalLocation = 0 | 1 | 2 | 3 | 4;

export interface DecalGeometry {
  location: DecalLocation;
  radius: number;
  angle: number;
}

export interface CarDoc {
  id: string;
  name: string;
  assetId: number;
  status: number;
  defaultDecalGeometry?: DecalGeometry[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CarFullDoc {
  id: string;
  name: LocalizedTextType;
  assetId: number;
  status: number;
  defaultDecalGeometry?: DecalGeometry[];
  createdAt?: Date;
  updatedAt?: Date;
}
