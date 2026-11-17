import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  UserNameHistory,
  UserNameHistoryDocument,
} from '../schemas/user-name-history.schema';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

@Injectable()
export class UserNameHistoryRepository {
  constructor(
    @InjectModel(UserNameHistory.name)
    private readonly model: Model<UserNameHistoryDocument>,
  ) {}

  /** Whether `name` was ever used by a player (any player but `exceptUserId`), ignoring case. */
  async isReserved(name: string, exceptUserId?: string): Promise<boolean> {
    const exact = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!exact) return false;
    const filter: Record<string, unknown> = {
      name: { $regex: `^${exact}$`, $options: 'i' },
    };
    if (exceptUserId && Types.ObjectId.isValid(exceptUserId)) {
      filter.userId = { $ne: new Types.ObjectId(exceptUserId) };
    }
    return (await this.model.exists(filter)) !== null;
  }

  /** Renames with a Rename Card (free My names switches don't use a card). */
  async countByUser(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    return this.model.countDocuments({
      userId: new Types.ObjectId(userId),
      kind: { $ne: 'switch' },
    });
  }

  /** Keeps a name a player is leaving (rename or a free switch). */
  async record(
    userId: string,
    name: string,
    at: Date,
    kind?: 'card' | 'switch',
  ): Promise<void> {
    await this.model.create([
      {
        userId: new Types.ObjectId(userId),
        name,
        changedAt: at,
        ...(kind ? { kind } : {}),
      },
    ]);
  }

  /** The player's left-behind names, newest first (My names, Auth #22). */
  async recent(
    userId: string,
    limit = 50,
  ): Promise<{ name: string; changedAt: Date; kind?: string }[]> {
    if (!Types.ObjectId.isValid(userId)) return [];
    return this.model
      .find(
        { userId: new Types.ObjectId(userId) },
        { _id: 0, name: 1, changedAt: 1, kind: 1 },
      )
      .sort({ changedAt: -1, _id: -1 })
      .limit(limit)
      .lean<{ name: string; changedAt: Date; kind?: string }[]>()
      .exec();
  }

  /** When the player last used the free switch (Auth #23 cooldown). */
  async lastSwitchAt(userId: string): Promise<Date | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    const row = await this.model
      .findOne(
        { userId: new Types.ObjectId(userId), kind: 'switch' },
        { changedAt: 1 },
      )
      .sort({ changedAt: -1 })
      .lean<{ changedAt: Date }>()
      .exec();
    return row?.changedAt ?? null;
  }

  /** Account purge hook. */
  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
