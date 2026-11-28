import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AntiCheatFlag,
  AntiCheatFlagDocument,
  AntiCheatFlagStatus,
} from '../schemas/anti-cheat-flag.schema';
import { Verdict } from '../rules/types';
import type { Finding } from '../rules/types';

@Injectable()
export class AntiCheatFlagRepository {
  constructor(
    @InjectModel(AntiCheatFlag.name)
    private readonly model: Model<AntiCheatFlagDocument>,
  ) {}

  /**
   * One row per match + slot. Re-validation refreshes an open (or closed)
   * row; a row an admin already released or voided is left as decided.
   * `autoClosedReason` (M26d, `test_account`) stores the row already closed:
   * it is logged but never reaches the review queue.
   */
  async upsert(
    row: {
      matchId: Types.ObjectId;
      userId: string;
      slot: number;
      mode: string;
      level: Verdict;
      reasons: string[];
      findings: Finding[];
      physicsV: number;
    },
    autoClosedReason: string | null = null,
  ): Promise<void> {
    const fields = {
      ...row,
      userId: new Types.ObjectId(row.userId),
      status: autoClosedReason
        ? AntiCheatFlagStatus.CLOSED
        : AntiCheatFlagStatus.OPEN,
      autoClosedReason,
    };
    const res = await this.model.updateOne(
      {
        matchId: row.matchId,
        slot: row.slot,
        status: { $in: [AntiCheatFlagStatus.OPEN, AntiCheatFlagStatus.CLOSED] },
      },
      { $set: fields },
    );
    if (res.matchedCount > 0) return;
    try {
      await this.model.create([fields]);
    } catch (err) {
      if ((err as { code?: number })?.code !== 11000) throw err;
    }
  }

  /** A clean re-validation closes an open row (admin decisions are kept). */
  async closeOpen(matchId: Types.ObjectId, slot: number): Promise<void> {
    await this.model.updateOne(
      { matchId, slot, status: AntiCheatFlagStatus.OPEN },
      {
        $set: {
          level: Verdict.NONE,
          reasons: [],
          findings: [],
          status: AntiCheatFlagStatus.CLOSED,
        },
      },
    );
  }
}
