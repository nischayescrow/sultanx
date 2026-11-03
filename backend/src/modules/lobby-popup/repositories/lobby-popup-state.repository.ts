import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import {
  LobbyPopupState,
  LobbyPopupStateDocument,
} from '../schemas/lobby-popup-state.schema';

export type PopupStateRow = MongoEntity<LobbyPopupState>;

export interface PopupShownInput {
  userId: string;
  popupId: string;
  impressionId: string;
  at: Date;
  /** Asia/Riyadh day of `at`. */
  dayKey: string;
  /** Start of the popup's current window. */
  windowFrom: Date;
}

@Injectable()
export class LobbyPopupStateRepository {
  constructor(
    @InjectModel(LobbyPopupState.name)
    private readonly model: Model<LobbyPopupStateDocument>,
  ) {}

  async findForUser(userId: string): Promise<PopupStateRow[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .lean<PopupStateRow[]>();
  }

  async findOne(
    userId: string,
    popupId: string,
  ): Promise<PopupStateRow | null> {
    return this.model
      .findOne({ userId: new Types.ObjectId(userId), popupId })
      .lean<PopupStateRow>();
  }

  /**
   * Counts one impression in a single atomic upsert: stamps `lastShownAt`,
   * adds 1 to the day and window counts (restarting them on a new day or
   * window). A replay of the last impression id changes nothing.
   */
  async recordShown(input: PopupShownInput): Promise<PopupStateRow> {
    const replay = { $eq: ['$lastImpressionId', input.impressionId] };
    const keep = (field: string, next: unknown) => ({
      $cond: [replay, `$${field}`, next],
    });
    const countUp = (count: string, key: string, value: unknown) =>
      keep(count, {
        $cond: [
          { $eq: [`$${key}`, value] },
          { $add: [{ $ifNull: [`$${count}`, 0] }, 1] },
          1,
        ],
      });

    const row = await this.model.collection.findOneAndUpdate(
      { userId: new Types.ObjectId(input.userId), popupId: input.popupId },
      [
        {
          $set: {
            dayCount: countUp('dayCount', 'dayKey', input.dayKey),
            windowCount: countUp('windowCount', 'windowFrom', input.windowFrom),
            lastShownAt: keep('lastShownAt', input.at),
            dayKey: keep('dayKey', input.dayKey),
            windowFrom: keep('windowFrom', input.windowFrom),
            updatedAt: keep('updatedAt', input.at),
            createdAt: { $ifNull: ['$createdAt', input.at] },
          },
        },
        { $set: { lastImpressionId: input.impressionId } },
      ],
      { upsert: true, returnDocument: 'after' },
    );
    if (!row) throw new Error('lobby popup state upsert returned no row');
    return row as unknown as PopupStateRow;
  }

  /** Account purge hook. */
  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
