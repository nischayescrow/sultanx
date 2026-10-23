import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  NotifDeliveryEvent,
  NotifDeliveryEventDocument,
} from '../schemas/delivery-event.schema';
import { DeliveryEvent } from '../types/notif.types';

@Injectable()
export class DeliveryEventRepository {
  constructor(
    @InjectModel(NotifDeliveryEvent.name)
    private readonly model: Model<NotifDeliveryEventDocument>,
  ) {}

  /** One row per (send, event); a repeat is a no-op. */
  async record(doc: NotifDeliveryEvent): Promise<boolean> {
    const res = await this.model.updateOne(
      { sendId: doc.sendId, event: doc.event },
      { $setOnInsert: doc },
      { upsert: true },
    );
    return res.upsertedCount === 1;
  }

  /** Events per variant for a campaign (scorecard funnel). */
  async countsForCampaign(
    campaignId: string,
  ): Promise<Record<string, Record<DeliveryEvent, number>>> {
    const rows = await this.model.aggregate<{
      _id: { v: string | null; e: DeliveryEvent };
      n: number;
    }>([
      { $match: { campaignId: new Types.ObjectId(campaignId) } },
      { $group: { _id: { v: '$variant', e: '$event' }, n: { $sum: 1 } } },
    ]);
    const out: Record<string, Record<DeliveryEvent, number>> = {};
    for (const r of rows) {
      const v = r._id.v ?? 'A';
      out[v] ??= {
        received: 0,
        opened: 0,
        dismissed: 0,
        deeplink_landed: 0,
      };
      out[v][r._id.e] = r.n;
    }
    return out;
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
