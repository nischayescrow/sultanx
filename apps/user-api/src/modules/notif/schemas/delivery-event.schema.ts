import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { DeliveryEvent } from '../types/notif.types';

/**
 * Client delivery events per send (Data Model `delivery_events`):
 * received / opened / dismissed / deeplink_landed. One row per
 * (send, event); kept 180 days. Feeds the scorecards (ADM-28).
 */
@Schema({
  collection: 'notif_delivery_events',
  timestamps: false,
  versionKey: false,
})
export class NotifDeliveryEvent {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  sendId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  campaignId: Types.ObjectId | null;

  @Prop({ type: String, default: null })
  variant: string | null;

  @Prop({ type: String, enum: DeliveryEvent, required: true })
  event: DeliveryEvent;

  @Prop({ type: Date, required: true })
  at: Date;
}

export type NotifDeliveryEventDocument = HydratedDocument<NotifDeliveryEvent>;

export const NotifDeliveryEventSchema =
  SchemaFactory.createForClass(NotifDeliveryEvent);

NotifDeliveryEventSchema.index(
  { sendId: 1, event: 1 },
  { unique: true, name: 'sendId_1_event_1_unique' },
);
NotifDeliveryEventSchema.index(
  { campaignId: 1, event: 1 },
  { name: 'campaignId_1_event_1' },
);
NotifDeliveryEventSchema.index(
  { at: 1 },
  { expireAfterSeconds: 180 * 24 * 60 * 60, name: 'at_1_ttl_180d' },
);
