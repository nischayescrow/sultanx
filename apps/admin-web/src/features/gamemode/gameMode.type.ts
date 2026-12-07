import type { LocalizedTextType } from "../../types/common.type";

export interface GameModeDoc {
  id: string;
  name: string;
  identity: string;
  purpose: string;
  map?: string;
  players: number;
  sessionTime: number;
  status: number;
  createdAt: string;
  updatedAt: string;
}

export interface GameModeFullDoc {
  id: string;
  name: LocalizedTextType;
  identity: string;
  purpose: LocalizedTextType;
  map?: string;
  players: number;
  sessionTime: number;
  status: number;
  createdAt: string;
  updatedAt: string;
}
