import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * Scheduler run markers (Architecture "Scheduler": idempotent by date key).
 * `key` = job + date key (+ zone bucket); the first replica to insert it
 * runs that bucket, a missed tick is picked up by the next one. Kept 60 days.
 */
@Schema({
  collection: 'notif_sched_marks',
  timestamps: false,
  versionKey: false,
})
export class NotifSchedMark {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: Date, required: true })
  at: Date;
}

export type NotifSchedMarkDocument = HydratedDocument<NotifSchedMark>;

export const NotifSchedMarkSchema =
  SchemaFactory.createForClass(NotifSchedMark);

NotifSchedMarkSchema.index({ key: 1 }, { unique: true, name: 'key_1_unique' });
NotifSchedMarkSchema.index(
  { at: 1 },
  { expireAfterSeconds: 60 * 24 * 60 * 60, name: 'at_1_ttl_60d' },
);
