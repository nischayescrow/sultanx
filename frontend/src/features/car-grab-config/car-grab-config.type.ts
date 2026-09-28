import type { LocalizedTextType } from "../../types/common.type";

export const CarGrabConfigStatus = {
  ACTIVE: "active",
  INACTIVE: "inactive",
} as const;

export type CarGrabConfigStatusValue =
  (typeof CarGrabConfigStatus)[keyof typeof CarGrabConfigStatus];

export const CarGrabStackSource = {
  GAME_DATA: "gameData",
  STORE: "store",
} as const;

export type CarGrabStackSourceValue =
  (typeof CarGrabStackSource)[keyof typeof CarGrabStackSource];

export interface CarGrabStackEntry {
  source: CarGrabStackSourceValue;
  sourceId: string;
}

export interface CarGrabConfigDoc {
  id: string;
  gameMode: string;
  gameModeName?: string;
  configVersion: number;
  status: CarGrabConfigStatusValue;
  minPlayers: number;
  everyNthChallenge: number;
  announcementLeadSeconds: number;
  previousWinnerDelaySeconds: number;
  announcementText?: string | null;
  stack: CarGrabStackEntry[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CarGrabConfigFullDoc
  extends Omit<CarGrabConfigDoc, "announcementText"> {
  announcementText?: LocalizedTextType | null;
}
