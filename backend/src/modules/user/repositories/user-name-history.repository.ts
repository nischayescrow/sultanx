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

  /** Renames a player made (one row per name left behind). */
  async countByUser(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    return this.model.countDocuments({ userId: new Types.ObjectId(userId) });
  }

  /** Keeps a name a player is leaving (rename). */
  async record(userId: string, name: string, at: Date): Promise<void> {
    await this.model.create([
      { userId: new Types.ObjectId(userId), name, changedAt: at },
    ]);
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
