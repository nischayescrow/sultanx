import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';

/**
 * Raw Play Real-time developer notifications (Pub/Sub push), one per
 * messageId. Pub/Sub delivers at least once: a processed messageId is
 * acknowledged without running again.
 */
@Schema({ collection: 'iap_rtdn_events', timestamps: true })
export class IapRtdnEvent {
  @Prop({ type: String, required: true })
  messageId: string;

  /** voided | one_time | subscription | test | unknown */
  @Prop({ type: String, required: true })
  type: string;

  @Prop({ type: String, required: false, default: undefined })
  purchaseToken?: string;

  @Prop({ type: SchemaTypes.Mixed, required: false, default: undefined })
  payload?: Record<string, unknown>;

  @Prop({ type: Date, required: false, default: undefined })
  processedAt?: Date;

  @Prop({ type: Number, default: 0 })
  attempts: number;

  @Prop({ type: String, required: false, default: undefined })
  lastError?: string;

  createdAt: Date;
  updatedAt: Date;
}

export type IapRtdnEventDocument = HydratedDocument<IapRtdnEvent>;
export const IapRtdnEventSchema = SchemaFactory.createForClass(IapRtdnEvent);

IapRtdnEventSchema.index(
  { messageId: 1 },
  { name: 'iap_rtdn_message_unique', unique: true },
);
