import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  MatchTelemetry,
  MatchTelemetryDocument,
} from '../schemas/match-telemetry.schema';

export type MatchTelemetryRow = MongoEntity<MatchTelemetry>;

@Injectable()
export class MatchTelemetryRepository {
  constructor(
    @InjectModel(MatchTelemetry.name)
    private readonly model: Model<MatchTelemetryDocument>,
  ) {}

  findBySeq(
    matchId: Types.ObjectId,
    slot: number,
    seq: number,
  ): Promise<MatchTelemetryRow | null> {
    return this.model.findOne({ matchId, slot, seq }).lean<MatchTelemetryRow>();
  }

  /** Highest accepted seq for a slot (the chain head). */
  findLast(
    matchId: Types.ObjectId,
    slot: number,
  ): Promise<MatchTelemetryRow | null> {
    return this.model
      .findOne({ matchId, slot })
      .sort({ seq: -1 })
      .lean<MatchTelemetryRow>();
  }

  /** Inserts a batch; false when the same `{matchId, slot, seq}` already exists. */
  async insert(row: MatchTelemetry): Promise<boolean> {
    try {
      await this.model.create([row]);
      return true;
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) return false;
      throw err;
    }
  }

  /** Batches of one slot in seq order, optionally only those touching [from, to). */
  findForSlot(
    matchId: Types.ObjectId,
    slot: number,
    range?: { from: number; to: number },
  ): Promise<MatchTelemetryRow[]> {
    const filter: Record<string, unknown> = { matchId, slot };
    if (range) {
      filter.tickStart = { $lt: range.to };
      filter.$expr = {
        $gt: [{ $add: ['$tickStart', '$tickCount'] }, range.from],
      };
    }
    return this.model.find(filter).sort({ seq: 1 }).lean<MatchTelemetryRow[]>();
  }

  /** Held match: keep its batches past the 30-day TTL. */
  async retain(matchId: Types.ObjectId): Promise<void> {
    await this.model.updateMany({ matchId }, { $set: { expireAt: null } });
  }
}
