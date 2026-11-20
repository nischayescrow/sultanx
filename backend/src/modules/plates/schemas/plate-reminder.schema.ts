import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

/** What a Captain asked to be reminded about (Ashish Q15, M20). */
export enum PlateReminderTarget {
  /** An upcoming Plate Drop Day (STO-23b "Remind me at 8 PM"). */
  DROP = 'drop',
  /** An upcoming Crown auction (STO-24 Upcoming "Remind me"). */
  AUCTION = 'auction',
}

/**
 * "Remind me": one row per Captain and target. The push goes once, when the
 * target opens (`sentAt` is the claim); clearing deletes an unsent row.
 */
@Schema({ collection: 'plate_reminders', timestamps: true })
export class PlateReminder {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: PlateReminderTarget, required: true })
  target: PlateReminderTarget;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  targetId: Types.ObjectId;

  /** The target's start when the reminder was set (the sweep's due time). */
  @Prop({ type: Date, required: true })
  opensAt: Date;

  /** Set once by the sweep that sends (or skips) the push. */
  @Prop({ type: Date, default: null })
  sentAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export const PlateReminderSchema = SchemaFactory.createForClass(PlateReminder);
PlateReminderSchema.index(
  { userId: 1, target: 1, targetId: 1 },
  { unique: true },
);
// The sweep: unsent reminders that are due.
PlateReminderSchema.index({ target: 1, sentAt: 1, opensAt: 1 });
