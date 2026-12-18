import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AntiCheatFlag,
  AntiCheatFlagDocument,
  AntiCheatFlagStatus,
  AntiCheatOutcome,
  type AntiCheatCorrection,
  type AntiCheatReclaim,
} from '../schemas/anti-cheat-flag.schema';
import { Verdict } from '../rules/types';
import type { Finding } from '../rules/types';

/** A stored flag row (lean). */
export type AntiCheatFlagRow = AntiCheatFlag & { _id: Types.ObjectId };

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

  // ------------------------------------------------ BF34a #12 admin review

  /** ADM-19a list, newest first (status / level / user indexes). */
  async adminList(
    filter: {
      status?: AntiCheatFlagStatus;
      level?: Verdict;
      userId?: Types.ObjectId;
      matchId?: Types.ObjectId;
    },
    limit: number,
    skip: number,
  ): Promise<{ rows: AntiCheatFlagRow[]; total: number }> {
    const q: Record<string, unknown> = {};
    if (filter.status) q.status = filter.status;
    if (filter.level) q.level = filter.level;
    if (filter.userId) q.userId = filter.userId;
    if (filter.matchId) q.matchId = filter.matchId;
    const [rows, total] = await Promise.all([
      this.model
        .find(q)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean<AntiCheatFlagRow[]>(),
      this.model.countDocuments(q),
    ]);
    return { rows, total };
  }

  async findById(id: Types.ObjectId): Promise<AntiCheatFlagRow | null> {
    return this.model.findById(id).lean<AntiCheatFlagRow>();
  }

  async findByIds(ids: Types.ObjectId[]): Promise<AntiCheatFlagRow[]> {
    if (ids.length === 0) return [];
    return this.model.find({ _id: { $in: ids } }).lean<AntiCheatFlagRow[]>();
  }

  /** The Captain's other flags, newest first (ADM-19b "Earlier flags"). */
  async recentOfUser(
    userId: Types.ObjectId,
    exceptId: Types.ObjectId,
    limit: number,
  ): Promise<AntiCheatFlagRow[]> {
    return this.model
      .find({ userId, _id: { $ne: exceptId } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<AntiCheatFlagRow[]>();
  }

  async countOpen(): Promise<number> {
    return this.model.countDocuments({ status: AntiCheatFlagStatus.OPEN });
  }

  /** Flags decided into `status` since `since` (status_1_decidedAt_-1). */
  async countDecidedSince(
    status: AntiCheatFlagStatus,
    since: Date,
  ): Promise<number> {
    return this.model.countDocuments({ status, decidedAt: { $gte: since } });
  }

  /**
   * Records a decision on a flag still in `from`. Null when it is no longer
   * there (another reviewer decided first): the caller answers 409.
   */
  async decide(
    id: Types.ObjectId,
    from: AntiCheatFlagStatus,
    fields: {
      status: AntiCheatFlagStatus;
      outcome: AntiCheatOutcome;
      decidedBy: Types.ObjectId;
      decidedAt: Date;
      decisionReason: string;
      suspensionId?: Types.ObjectId | null;
    },
  ): Promise<AntiCheatFlagRow | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, status: from },
        { $set: { ...fields, suspensionId: fields.suspensionId ?? null } },
        { returnDocument: 'after' },
      )
      .lean<AntiCheatFlagRow>();
  }

  /** Puts back a decision that could not finish (undo of `decide`). */
  async restore(row: AntiCheatFlagRow): Promise<void> {
    await this.model.updateOne(
      { _id: row._id },
      {
        $set: {
          status: row.status,
          outcome: row.outcome ?? null,
          decidedBy: row.decidedBy ?? null,
          decidedAt: row.decidedAt ?? null,
          decisionReason: row.decisionReason ?? null,
          suspensionId: row.suspensionId ?? null,
        },
      },
    );
  }

  /** Flags whose match the server voided on its own (VOID verdict). */
  async countAutoVoidedSince(since: Date): Promise<number> {
    return this.model.countDocuments({
      // $in on the leading key keeps status_1_level_1_createdAt_-1 usable.
      status: { $in: Object.values(AntiCheatFlagStatus) },
      level: Verdict.VOID,
      createdAt: { $gte: since },
    });
  }

  /** The suspension an ADM-19b Suspend made (flag ↔ appeal link). */
  async linkSuspension(
    id: Types.ObjectId,
    suspensionId: Types.ObjectId,
  ): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { suspensionId } });
  }

  async setReclaim(
    id: Types.ObjectId,
    reclaim: AntiCheatReclaim,
  ): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { reclaim } });
  }

  async setCorrection(
    id: Types.ObjectId,
    correction: AntiCheatCorrection | null,
  ): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { correction } });
  }
}
