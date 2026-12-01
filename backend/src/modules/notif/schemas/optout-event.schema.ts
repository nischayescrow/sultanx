import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * BF34b NEW-16 · ADM-25 "opt-out ticker" (Notifications › Admin Panel Live
 * Monitor; KPI "Category opt-out rate: notif_settings_changed disable").
 * One row each time a Captain turns push or a category off. No user id is
 * kept (the ticker and rates need none, and an account purge has nothing to
 * delete). The last push the Captain got in that category is kept, so a
 * campaign's share can be counted.
 */
@Schema({
  collection: 'notif_optout_events',
  timestamps: false,
  versionKey: false,
})
export class NotifOptoutEvent {
  /** A category, or `push` when push as a whole was turned off. */
  @Prop({ type: String, required: true })
  scope: string;

  @Prop({ type: Date, required: true })
  at: Date;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  lastCampaignId: Types.ObjectId | null;

  @Prop({ type: String, default: null })
  lastNt: string | null;

  /** Seconds between that push and the opt-out; null with no push. */
  @Prop({ type: Number, default: null })
  sincePushS: number | null;
}

export type NotifOptoutEventDocument = HydratedDocument<NotifOptoutEvent>;
export const NotifOptoutEventSchema =
  SchemaFactory.createForClass(NotifOptoutEvent);
NotifOptoutEventSchema.index({ at: -1 }, { name: 'at_-1' });
NotifOptoutEventSchema.index(
  { lastCampaignId: 1, at: -1 },
  { name: 'lastCampaignId_1_at_-1' },
);
