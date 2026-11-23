import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  RenameCardCredit,
  RenameCardCreditDocument,
} from './schemas/rename-card-credit.schema';

/**
 * `rename_card_credits` (M21): the Rename Card audit trail. Rows are written
 * only by `RenameCardStack`, with the stack change; this repository reads
 * them and purges them.
 */
@Injectable()
export class RenameCardCreditRepository {
  constructor(
    @InjectModel(RenameCardCredit.name)
    private readonly model: Model<RenameCardCreditDocument>,
  ) {}

  /** Σ of this player's rows (it equals the stack). */
  async sum(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    const [row] = await this.model
      .aggregate<{ n: number }>([
        { $match: { userId: new Types.ObjectId(userId) } },
        { $group: { _id: null, n: { $sum: '$qty' } } },
      ])
      .exec();
    return row?.n ?? 0;
  }

  async findByRef(ref: string) {
    return this.model.findOne({ ref }).lean().exec();
  }

  /** Account purge hook (Legal Rule 3): item history goes; RG stays in the ledger. */
  async deleteByUserId(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
