export interface GameModeResDoc {
  id: string;
  name: string;
  identity: string;
  /** Canonical mode id, e.g. `drift_duel` (Handoff D8). */
  code?: string;
  purpose: string;
  map: string;
  players: number;
  sessionTime: number;
  status?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GameModeFindAllResType {
  data: Partial<GameModeResDoc>[];
  total: number;
}
