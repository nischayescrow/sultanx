import type { ClientSummary } from '@/modules/match/types/match.types';
import type { Timeline } from '@/modules/scoring/scoring.types';
import type { Observation } from '@/modules/telemetry/telemetry.zod';

/**
 * Verdict per participant (P1 T15, AC-R11/R12, H-D1):
 * VOID = no EXP/RXP/RC + generic notice; HOLD = rewards withheld until an
 * admin releases or voids; REVIEW = flag only, rewards paid.
 */
export enum Verdict {
  NONE = 'none',
  REVIEW = 'review',
  HOLD = 'hold',
  VOID = 'void',
}

const ORDER: Verdict[] = [
  Verdict.NONE,
  Verdict.REVIEW,
  Verdict.HOLD,
  Verdict.VOID,
];

export function worst(a: Verdict, b: Verdict): Verdict {
  return ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b;
}

/** Rule ids (internal; players only ever see a generic notice, AC-R12). */
export enum RuleId {
  MAX_SPEED = 'max_speed',
  MAX_ACCEL = 'max_accel',
  IMPLIED_COLLISION = 'implied_collision',
  POS_VEL = 'pos_vel',
  TIME_DILATION = 'time_dilation',
  INGEST = 'ingest',
  CLIENT_DIVERGENCE = 'client_divergence',
  HUD_DIVERGENCE = 'hud_divergence',
  SUMMARY_DIVERGENCE = 'summary_divergence',
  OBSERVATION_DIVERGENCE = 'observation_divergence',
  OUTLIER = 'outlier',
  REPEAT_OPPONENT = 'repeat_opponent',
}

export interface Finding {
  rule: RuleId;
  verdict: Verdict;
  detail: string;
}

export interface SlotBatch {
  tickStart: number;
  tickCount: number;
  receivedAt: Date;
  hud: { points_total: number } | null;
  observed: Observation[];
}

/** One participant's evidence, as loaded for validation. */
export interface SlotData {
  slot: number;
  userId: string;
  ticketId: string;
  timeline: Timeline;
  batches: SlotBatch[];
  ingestFlags: string[];
  clientSummary: ClientSummary | null;
}

/** Sample index of an absolute tick, or -1 when the slot has no data there. */
export function indexAt(
  t: Timeline,
  tick: number,
  inactiveBit: number,
): number {
  const i = tick - t.tick_start;
  if (i < 0 || i >= t.samples.fl.length) return -1;
  return t.samples.fl[i] & inactiveBit ? -1 : i;
}
