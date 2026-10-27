import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { BotAccount, BotAccountDocument } from '../schemas/bot-account.schema';

export type BotAccountRow = MongoEntity<BotAccount>;

@Injectable()
export class BotAccountRepository {
  constructor(
    @InjectModel(BotAccount.name)
    private readonly model: Model<BotAccountDocument>,
  ) {}

  /** Takes one free bot (atomic): its lease runs until `until`. */
  leaseOne(
    matchId: Types.ObjectId,
    now: Date,
    until: Date,
    exclude: Types.ObjectId[],
  ): Promise<BotAccountRow | null> {
    return this.model
      .findOneAndUpdate(
        {
          active: true,
          leasedUntil: { $lte: now },
          userId: { $nin: exclude },
        },
        { $set: { leasedUntil: until, leasedMatchId: matchId } },
        { returnDocument: 'after', sort: { leasedUntil: 1 } },
      )
      .lean<BotAccountRow>();
  }

  async insertLeased(
    userId: Types.ObjectId,
    matchId: Types.ObjectId,
    until: Date,
  ): Promise<BotAccountRow> {
    const [row] = await this.model.create([
      { userId, active: true, leasedUntil: until, leasedMatchId: matchId },
    ]);
    return row.toObject();
  }

  async releaseForMatch(matchId: Types.ObjectId, now: Date): Promise<void> {
    await this.model.updateMany(
      { leasedMatchId: matchId },
      { $set: { leasedUntil: now, leasedMatchId: null } },
    );
  }

  async releaseUsers(userIds: string[], now: Date): Promise<void> {
    await this.model.updateMany(
      { userId: { $in: userIds.map((id) => new Types.ObjectId(id)) } },
      { $set: { leasedUntil: now, leasedMatchId: null } },
    );
  }

  async isBot(userId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    return (
      (await this.model.exists({ userId: new Types.ObjectId(userId) })) !== null
    );
  }

  async botUserIds(userIds: string[]): Promise<Set<string>> {
    const ids = userIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return new Set();
    const rows = await this.model
      .find({ userId: { $in: ids } }, { userId: 1 })
      .lean<{ userId: Types.ObjectId }[]>();
    return new Set(rows.map((r) => String(r.userId)));
  }
}
