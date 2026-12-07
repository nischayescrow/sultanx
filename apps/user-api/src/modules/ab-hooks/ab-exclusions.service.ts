import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AntiCheatFlag,
  AntiCheatFlagStatus,
} from '../anti-cheat/schemas/anti-cheat-flag.schema';
import { Match } from '../match/schemas/match.schema';
import { Suspension } from '../support/schemas/suspension.schema';
import { SuspensionStatus } from '../support/types/support.types';

/** A/B Specs EX-007: "a voided match or suspension in the last 30 days". */
export const CHEAT_LOOKBACK_DAYS = 30;

/**
 * BF16 A/B exclusion "cheat-flagged" (A/B Testing › Specs EX-007, Ashish
 * 2026-11-27): an open Anti-Cheat review flag, or a voided match or a
 * suspension in the last 30 days, at the moment of assignment.
 */
@Injectable()
export class AbExclusionsService {
  constructor(
    @InjectModel(AntiCheatFlag.name)
    private readonly flags: Model<AntiCheatFlag>,
    @InjectModel(Match.name) private readonly matches: Model<Match>,
    @InjectModel(Suspension.name)
    private readonly suspensions: Model<Suspension>,
  ) {}

  /** True when the Captain is cheat-flagged at `now`. Throws on a read failure. */
  async cheatFlagged(userId: string, now: Date): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const uid = new Types.ObjectId(userId);
    const since = new Date(now.getTime() - CHEAT_LOOKBACK_DAYS * 86_400_000);
    const [flag, voided, suspended] = await Promise.all([
      // Open review flag (any age), or a flag an admin voided in the window.
      this.flags.exists({
        userId: uid,
        $or: [
          { status: AntiCheatFlagStatus.OPEN },
          { status: AntiCheatFlagStatus.VOIDED, updatedAt: { $gte: since } },
        ],
      }),
      // A match whose result was voided at settlement in the window.
      this.matches.exists({
        endedAt: { $gte: since },
        participants: {
          $elemMatch: { userId: uid, 'settlement.state': 'voided' },
        },
      }),
      // A suspension in effect at any time in the window (a reversed one
      // was a mistake and does not count).
      this.suspensions.exists({
        userId: uid,
        status: { $ne: SuspensionStatus.REVERSED },
        startsAt: { $lte: now },
        $and: [
          { $or: [{ endsAt: null }, { endsAt: { $gte: since } }] },
          { $or: [{ liftedAt: null }, { liftedAt: { $gte: since } }] },
        ],
      }),
    ]);
    return !!(flag || voided || suspended);
  }
}
