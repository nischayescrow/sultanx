import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  IapRtdnEvent,
  IapRtdnEventDocument,
} from '../schemas/iap-rtdn-event.schema';
import { MongoEntity } from '@/types/common.type';

@Injectable()
export class IapRtdnEventRepository {
  constructor(
    @InjectModel(IapRtdnEvent.name)
    private readonly model: Model<IapRtdnEventDocument>,
  ) {}

  /** Records the message (or counts another attempt) and returns it. */
  async begin(
    data: Pick<
      IapRtdnEvent,
      'messageId' | 'type' | 'purchaseToken' | 'payload'
    >,
  ): Promise<MongoEntity<IapRtdnEvent>> {
    const { messageId, ...rest } = data;
    return this.model
      .findOneAndUpdate(
        { messageId },
        { $setOnInsert: rest, $inc: { attempts: 1 } },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<MongoEntity<IapRtdnEvent>>();
  }

  async markProcessed(messageId: string): Promise<void> {
    await this.model.updateOne(
      { messageId },
      { $set: { processedAt: new Date() }, $unset: { lastError: 1 } },
    );
  }

  async markFailed(messageId: string, error: string): Promise<void> {
    await this.model.updateOne(
      { messageId },
      { $set: { lastError: error.slice(0, 500) } },
    );
  }
}
