import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** One claimed login-calendar day (LIV-02). */
@Schema({ _id: false })
export class LiveEventCalendarClaim {
  /** 1…7. */
  @Prop({ type: Number, required: true, min: 1, max: 7 })
  day: number;

  /** Riyadh day of the claim (`YYYY-MM-DD`): one claim per day per event. */
  @Prop({ type: String, required: true })
  dayKey: string;

  /** Reward-grant key (idempotent payout). */
  @Prop({ type: String, required: true })
  grantKey: string;

  @Prop({ type: Date, required: true })
  at: Date;
}

const LiveEventCalendarClaimSchema = SchemaFactory.createForClass(
  LiveEventCalendarClaim,
);

/** Progress of one event mission (LIV-03 / PRG-12e). */
@Schema({ _id: false })
export class LiveEventMissionProgress {
  @Prop({ type: String, required: true })
  id: string;

  /** Progress units (SR1 in seconds), as the season missions. */
  @Prop({ type: Number, default: 0 })
  count: number;

  /** SR6 streak helper (Mission Machine), as the season missions. */
  @Prop({ type: Number, default: 0 })
  stateCount: number;

  @Prop({ type: Date, default: null })
  completedAt: Date | null;

  /** BPXP credited on completion (null = no active pass). */
  @Prop({ type: Number, default: null })
  bpxp: number | null;
}

const LiveEventMissionProgressSchema = SchemaFactory.createForClass(
  LiveEventMissionProgress,
);

/** How an Event Set was paid: the M17 RG pipeline, or the dev-only grant (tests). */
export type LiveEventPaidVia = 'm17' | 'dev_grant';

@Schema({ _id: false })
export class LiveEventSetPurchase {
  @Prop({ type: String, required: true })
  bundleId: string;

  @Prop({ type: Number, required: true })
  rg: number;

  @Prop({ type: [String], default: [] })
  items: string[];

  @Prop({ type: String, enum: ['m17', 'dev_grant'], required: true })
  via: LiveEventPaidVia;

  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: String, default: null })
  orderId: string | null;

  @Prop({ type: Date, required: true })
  at: Date;
}

const LiveEventSetPurchaseSchema =
  SchemaFactory.createForClass(LiveEventSetPurchase);

/** One row per Captain and event (M24). */
@Schema({ collection: 'live_event_states', timestamps: true })
export class LiveEventState {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  eventId: string;

  @Prop({ type: [LiveEventCalendarClaimSchema], default: [] })
  calendar: LiveEventCalendarClaim[];

  @Prop({ type: [LiveEventMissionProgressSchema], default: [] })
  missions: LiveEventMissionProgress[];

  @Prop({ type: LiveEventSetPurchaseSchema, default: null })
  set: LiveEventSetPurchase | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type LiveEventStateDocument = HydratedDocument<LiveEventState>;
export const LiveEventStateSchema =
  SchemaFactory.createForClass(LiveEventState);

LiveEventStateSchema.index({ userId: 1, eventId: 1 }, { unique: true });
LiveEventStateSchema.index({ eventId: 1 });
