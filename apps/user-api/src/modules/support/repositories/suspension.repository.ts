import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { Suspension, SuspensionDocument } from '../schemas/suspension.schema';
import { SuspensionReason, SuspensionStatus } from '../types/support.types';

@Injectable()
export class SuspensionRepository {
  constructor(
    @InjectModel(Suspension.name)
    private readonly suspensions: Model<SuspensionDocument>,
  ) {}

  /** Throws a duplicate-key error when the account already has an active one. */
  async create(args: {
    caseNo: string;
    userId: string;
    reason: SuspensionReason;
    caseId: string | null;
    startsAt: Date;
    endsAt: Date | null;
    durationDays: number | null;
    /** Null when the server makes it (a ban with no case, rule 17). */
    createdBy: string | null;
    note: string | null;
    /** BF34a #12: the anti-cheat flags behind an ADM-19b Suspend. */
    flagIds?: Types.ObjectId[];
  }): Promise<MongoEntity<Suspension>> {
    const doc = await this.suspensions.create({
      caseNo: args.caseNo,
      userId: new Types.ObjectId(args.userId),
      reason: args.reason,
      caseId: args.caseId ? new Types.ObjectId(args.caseId) : null,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      durationDays: args.durationDays,
      createdBy: args.createdBy ? new Types.ObjectId(args.createdBy) : null,
      note: args.note,
      flagIds: args.flagIds ?? [],
    });
    return doc.toObject();
  }

  /** Undo of a suspend that could not finish (account or case write failed). */
  async deleteById(id: Types.ObjectId): Promise<void> {
    await this.suspensions.deleteOne({ _id: id });
  }

  async active(userId: string): Promise<MongoEntity<Suspension> | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    return this.suspensions
      .findOne({
        userId: new Types.ObjectId(userId),
        status: SuspensionStatus.ACTIVE,
      })
      .lean();
  }

  async findById(id: Types.ObjectId): Promise<MongoEntity<Suspension> | null> {
    return this.suspensions.findById(id).lean();
  }

  async history(
    userId: string,
    limit: number,
  ): Promise<MongoEntity<Suspension>[]> {
    return this.suspensions
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ startsAt: -1, _id: -1 })
      .limit(limit)
      .lean();
  }

  /** Active → `status`; null when it was not active any more. */
  async close(
    id: Types.ObjectId,
    status: SuspensionStatus.ENDED | SuspensionStatus.REVERSED,
    now: Date,
  ): Promise<MongoEntity<Suspension> | null> {
    return this.suspensions
      .findOneAndUpdate(
        { _id: id, status: SuspensionStatus.ACTIVE },
        { $set: { status, liftedAt: now } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** Rule 15: claims the one appeal; false when it was already used. */
  async claimAppeal(
    id: Types.ObjectId,
    ticketId: Types.ObjectId,
  ): Promise<boolean> {
    const res = await this.suspensions.updateOne(
      { _id: id, appealTicketId: null },
      { $set: { appealTicketId: ticketId } },
    );
    return res.modifiedCount === 1;
  }

  /** Temporary suspensions past their end, oldest first. */
  async due(now: Date, limit: number): Promise<MongoEntity<Suspension>[]> {
    return this.suspensions
      .find({
        status: SuspensionStatus.ACTIVE,
        endsAt: { $ne: null, $lte: now },
      })
      .sort({ endsAt: 1 })
      .limit(limit)
      .lean();
  }
}
