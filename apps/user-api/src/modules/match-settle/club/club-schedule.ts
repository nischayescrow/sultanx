import { createHash } from 'node:crypto';

/**
 * Drift Club Micro Challenge clock (Drift Club R15/R18, H-#10; G04), pure.
 *
 * A room starts in free roam. Slot k (0, 1, …) is one cycle of `roam_s` free
 * roam then a `challenge_s` challenge:
 *   challenge k = [epoch + roam + k × (roam + challenge), + challenge).
 * Every `grab_slot_frequency`-th slot (DC-R20, default 4th, range 3–5) is a
 * Car Grab instead of a challenge, when the room qualifies at announce time.
 */

/** DC Challenges sheet: the Micro Challenge pool. */
export const CLUB_CHALLENGES = ['CH-01', 'CH-02'] as const;
export type ClubChallengeId = (typeof CLUB_CHALLENGES)[number];

export interface ClubClock {
  epoch: Date;
  challenge_s: number;
  roam_s: number;
}

export interface SlotTimes {
  slot: number;
  /** Challenge (or Car Grab spawn) start. */
  startsAt: Date;
  /** Challenge end (exclusive). */
  endsAt: Date;
}

export function cycleMs(clock: ClubClock): number {
  return (clock.roam_s + clock.challenge_s) * 1000;
}

export function slotTimes(clock: ClubClock, slot: number): SlotTimes {
  const start =
    clock.epoch.getTime() + clock.roam_s * 1000 + slot * cycleMs(clock);
  return {
    slot,
    startsAt: new Date(start),
    endsAt: new Date(start + clock.challenge_s * 1000),
  };
}

/** The slot running now, or the next one during free roam (never negative). */
export function slotAt(clock: ClubClock, now: Date): number {
  const sinceFirstEnd =
    now.getTime() -
    (clock.epoch.getTime() + (clock.roam_s + clock.challenge_s) * 1000);
  if (sinceFirstEnd < 0) return 0;
  return Math.floor(sinceFirstEnd / cycleMs(clock)) + 1;
}

/** DC-R20: every Nth slot (slots 3, 7, 11 … for N = 4) may be a Car Grab. */
export function isGrabSlot(slot: number, frequency: number): boolean {
  return frequency > 0 && (slot + 1) % frequency === 0;
}

/** Car Grab slots before `slot` in this room: the stack index of its car (DC-R19 cycling). */
export function grabOrdinal(slot: number, frequency: number): number {
  return frequency > 0 ? Math.floor((slot + 1) / frequency) - 1 : 0;
}

/**
 * DC-R15: the server picks the challenge from the pool. Seeded by room and
 * slot so every client and every server replica agrees.
 */
export function pickChallenge(room: string, slot: number): ClubChallengeId {
  const h = createHash('sha256').update(`${room}:${slot}`).digest();
  return CLUB_CHALLENGES[h.readUInt32BE(0) % CLUB_CHALLENGES.length];
}

export interface RankInput {
  key: string;
  value: number;
}

export interface RankedRow extends RankInput {
  position: number;
  prize: number;
}

/**
 * DC-R17: top 3 win 3 / 2 / 1. Ties get the higher prize and the next place
 * is skipped (1, 1, 3). A value of 0 does not place (user decision G04).
 * Rows are returned best first; equal values keep input order.
 */
export function rankChallenge(
  rows: readonly RankInput[],
  prizes: readonly number[],
): RankedRow[] {
  const placed = rows
    .filter((r) => r.value > 0)
    .map((r, i) => ({ ...r, i }))
    .sort((a, b) => b.value - a.value || a.i - b.i);
  const out: RankedRow[] = [];
  placed.forEach((r, idx) => {
    const position =
      idx > 0 && placed[idx - 1].value === r.value
        ? out[idx - 1].position
        : idx + 1;
    out.push({
      key: r.key,
      value: r.value,
      position,
      prize: prizes[position - 1] ?? 0,
    });
  });
  return out;
}
