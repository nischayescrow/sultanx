import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  NotifOptoutEvent,
  NotifOptoutEventDocument,
} from '../schemas/optout-event.schema';

export type OptoutEventRow = NotifOptoutEvent & { _id: Types.ObjectId };

/** BF34b NEW-16: push / category turn-offs for the ADM-25 ticker. */
@Injectable()
export class OptoutEventRepository {
  constructor(
    @InjectModel(NotifOptoutEvent.name)
    private readonly model: Model<NotifOptoutEventDocument>,
  ) {}

  async record(rows: NotifOptoutEvent[]): Promise<void> {
    if (rows.length) await this.model.insertMany(rows, { ordered: false });
  }

  recent(limit: number): Promise<OptoutEventRow[]> {
    return this.model
      .find()
      .sort({ at: -1 })
      .limit(limit)
      .lean<OptoutEventRow[]>();
  }

  async countsSince(since: Date): Promise<Record<string, number>> {
    const rows = await this.model.aggregate<{ _id: string; n: number }>([
      { $match: { at: { $gte: since } } },
      { $group: { _id: '$scope', n: { $sum: 1 } } },
    ]);
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }

  /**
   * Turn-offs within `withinS` seconds of a push from each campaign. Maulik
   * §107: each turn-off row holds only the Captain's most recent push (in
   * that category, or any category for `push`), so with two pushes inside
   * the window only the later campaign counts it, never both. `withinS`
   * comes from `notif_guardrails.opt_out_window_h` on every read.
   */
  async perCampaign(
    campaignIds: Types.ObjectId[],
    withinS: number,
  ): Promise<Record<string, number>> {
    if (!campaignIds.length) return {};
    const rows = await this.model.aggregate<{ _id: Types.ObjectId; n: number }>(
      [
        {
          $match: {
            lastCampaignId: { $in: campaignIds },
            sincePushS: { $lte: withinS },
          },
        },
        { $group: { _id: '$lastCampaignId', n: { $sum: 1 } } },
      ],
    );
    return Object.fromEntries(rows.map((r) => [String(r._id), r.n]));
  }
}
