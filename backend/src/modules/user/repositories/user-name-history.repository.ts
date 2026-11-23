import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  UserNameHistory,
  UserNameHistoryDocument,
  UserNameHistoryKind,
} from '../schemas/user-name-history.schema';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

@Injectable()
export class UserNameHistoryRepository {
  constructor(
    @InjectModel(UserNameHistory.name)
    private readonly model: Model<UserNameHistoryDocument>,
  ) {}

  /**
   * Whether `name` was ever used by a player (any player but `exceptUserId`),
   * ignoring case. A name removed by moderation (`removed`, M21) stays
   * blocked for its owner too.
   */
  async isReserved(name: string, exceptUserId?: string): Promise<boolean> {
    const exact = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!exact) return false;
    const filter: Record<string, unknown> = {
      name: { $regex: `^${exact}$`, $options: 'i' },
    };
    if (exceptUserId && Types.ObjectId.isValid(exceptUserId)) {
      filter.$or = [
        { userId: { $ne: new Types.ObjectId(exceptUserId) } },
        { kind: 'removed' },
      ];
    }
    return (await this.model.exists(filter)) !== null;
  }

  /**
   * Renames with a Rename Card (free My names switches and names removed by
   * moderation don't use a card).
   */
  async countByUser(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    return this.model.countDocuments({
      userId: new Types.ObjectId(userId),
      kind: { $nin: ['switch', 'removed'] },
    });
  }

  /**
   * Keeps a name a player is leaving (rename, a free switch, or removed by
   * moderation). Returns the row id, so `remove` can undo it.
   */
  async record(
    userId: string,
    name: string,
    at: Date,
    kind?: UserNameHistoryKind,
  ): Promise<string> {
    const [row] = await this.model.create([
      {
        userId: new Types.ObjectId(userId),
        name,
        changedAt: at,
        ...(kind ? { kind } : {}),
      },
    ]);
    return String(row._id);
  }

  /** Undoes `record` when the name change after it failed (M21). */
  async remove(id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) return;
    await this.model.deleteOne({ _id: new Types.ObjectId(id) });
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

  /**
   * Each player's latest name change since `since` (Profile #19 ↺, Friend
   * #36; M21). A latest change by moderation (`removed`) gives nothing, so a
   * removed name is never shown as "Previously".
   */
  async latestChanges(
    userIds: string[],
    since: Date,
  ): Promise<Map<string, { name: string; changedAt: Date }>> {
    const ids = [...new Set(userIds)]
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    const out = new Map<string, { name: string; changedAt: Date }>();
    if (ids.length === 0) return out;
    const rows = await this.model
      .aggregate<{
        _id: Types.ObjectId;
        name: string;
        changedAt: Date;
        kind?: string;
      }>([
        { $match: { userId: { $in: ids }, changedAt: { $gte: since } } },
        { $sort: { changedAt: -1, _id: -1 } },
        {
          $group: {
            _id: '$userId',
            name: { $first: '$name' },
            changedAt: { $first: '$changedAt' },
            kind: { $first: '$kind' },
          },
        },
      ])
      .exec();
    for (const r of rows) {
      if (r.kind === 'removed') continue;
      out.set(String(r._id), { name: r.name, changedAt: r.changedAt });
    }
    return out;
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
