export enum LxpBoostSource {
  DAILY_REWARD = 'daily_reward',
}

export interface LxpBoostGrantParams {
  userId: string;
  source: LxpBoostSource;
  /** Idempotency: a second grant with the same ref returns the first boost. */
  sourceRef: string;
  multiplier: number;
  durationS: number;
  /** Server time the timer starts (the claim instant, DR R6). */
  startsAt: Date;
}

export interface LxpBoostView {
  id: string;
  source: LxpBoostSource;
  multiplier: number;
  starts_at: string;
  ends_at: string;
}
