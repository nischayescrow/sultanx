import type { LocalizedTextType } from "../../types/common.type";

export enum DecalLocation {
  FRONT = 0,
  REAR = 1,
  LEFT = 2,
  RIGHT = 3,
  TOP = 4,
}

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
