import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum PushAudienceType {
  PLAYERS = 0,
  GROUP = 1,
  CREW = 2,
  ALL_ACTIVE = 3,
  FILTER = 4,
  SEGMENT = 5,
}

export enum PushRepeat {
  DAY = 1,
  WEEK = 2,
}

export enum PushCampaignStatus {
  DRAFT = 0,
  SCHEDULED = 1,
  SENDING = 2,
  SENT = 3,
  FAILED = 4,
  CANCELLED = 5,
  IN_REVIEW = 6,
}

export enum PushScheduleMode {
  ONCE = 0,
  RECURRING = 1,
}

@Schema({ _id: false })
export class PushDataEntry {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: String, required: true })
  value: string;
}

export const PushDataEntrySchema = SchemaFactory.createForClass(PushDataEntry);

@Schema({ _id: false })
export class PushFailure {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  playerId: string;

  @Prop({ type: String, required: true })
  reason: string;
}

export const PushFailureSchema = SchemaFactory.createForClass(PushFailure);

@Schema({ _id: false })
export class PushPlayerFilter {
  @Prop({ type: [Number], default: [] })
  ranks: number[];

  @Prop({ type: Number, default: null })
  levelMin: number | null;

  @Prop({ type: Number, default: null })
  levelMax: number | null;

  @Prop({ type: Number, default: null })
  inactiveDays: number | null;

  @Prop({ type: Number, default: null })
  platform: number | null;

  @Prop({ type: String, default: null })
  language: string | null;

  @Prop({ type: Boolean, default: false })
  tutorialIncomplete: boolean;

  @Prop({ type: Boolean, default: false })
  notInCrew: boolean;
}

export const PushPlayerFilterSchema = SchemaFactory.createForClass(PushPlayerFilter);

@Schema({
  collection: 'notification-campaigns',
  timestamps: true,
})
export class NotificationCampaign {
  @Prop({ type: String, required: true, maxlength: 120 })
  titleEn: string;

  @Prop({ type: String, required: true, maxlength: 500 })
  bodyEn: string;

  @Prop({ type: String, required: true, maxlength: 120 })
  titleAr: string;

  @Prop({ type: String, required: true, maxlength: 500 })
  bodyAr: string;

  @Prop({ type: String, default: null, maxlength: 300 })
  deepLink: string | null;

  @Prop({ type: String, default: null, maxlength: 1000 })
  imageUrl: string | null;

  @Prop({ type: String, default: null, maxlength: 40 })
  ctaEn: string | null;

  @Prop({ type: String, default: null, maxlength: 40 })
  ctaAr: string | null;

  @Prop({ type: String, default: null, maxlength: 8 })
  ntId: string | null;

  @Prop({ type: String, default: null, maxlength: 1 })
  templateVariant: string | null;

  @Prop({ type: String, default: null, maxlength: 1 })
  templateVariantB: string | null;

  @Prop({ type: String, default: null, maxlength: 120 })
  titleEnB: string | null;

  @Prop({ type: String, default: null, maxlength: 500 })
  bodyEnB: string | null;

  @Prop({ type: String, default: null, maxlength: 120 })
  titleArB: string | null;

  @Prop({ type: String, default: null, maxlength: 500 })
  bodyArB: string | null;

  @Prop({ type: String, default: null, maxlength: 40 })
  ctaEnB: string | null;

  @Prop({ type: String, default: null, maxlength: 40 })
  ctaArB: string | null;

  @Prop({ type: String, default: null, maxlength: 1000 })
  imageUrlB: string | null;

  @Prop({ type: Number, default: null, min: 1, max: 99 })
  splitPercent: number | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'NotificationTemplate', default: null })
  templateEnId: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'NotificationTemplate', default: null })
  templateArId: Types.ObjectId | null;

  @Prop({ type: Number, enum: PushScheduleMode, default: PushScheduleMode.ONCE })
  scheduleMode: PushScheduleMode;

  @Prop({ type: Number, enum: PushRepeat, default: null })
  repeatEvery: PushRepeat | null;

  @Prop({ type: Boolean, default: false })
  localTime: boolean;

  @Prop({ type: Number, default: null, min: 0, max: 100 })
  holdoutPercent: number | null;

  @Prop({ type: [PushDataEntrySchema], default: [] })
  data: PushDataEntry[];

  @Prop({ type: Number, enum: PushAudienceType, required: true })
  audienceType: PushAudienceType;

  @Prop({ type: [SchemaTypes.ObjectId], ref: 'User', default: [] })
  playerIds: Types.ObjectId[];

  @Prop({ type: SchemaTypes.ObjectId, ref: 'NotificationGroup', default: null })
  groupId: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', default: null })
  crewId: Types.ObjectId | null;

  @Prop({ type: String, default: null, maxlength: 8 })
  segmentId: string | null;

  @Prop({ type: String, required: true })
  audienceLabel: string;

  @Prop({ type: PushPlayerFilterSchema, default: null })
  playerFilter: PushPlayerFilter | null;

  @Prop({
    type: Number,
    enum: PushCampaignStatus,
    default: PushCampaignStatus.DRAFT,
    index: true,
  })
  status: PushCampaignStatus;

  @Prop({ type: Date, default: null })
  scheduledAt: Date | null;

  @Prop({ type: Date, default: null })
  sentAt: Date | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  approvedBy: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  firstApprovedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  approvedAt: Date | null;

  @Prop({ type: String, default: null, maxlength: 500 })
  reviewComment: string | null;

  @Prop({ type: Number, default: 0 })
  targetedCount: number;

  @Prop({ type: Number, default: 0 })
  successCount: number;

  @Prop({ type: Number, default: 0 })
  failureCount: number;

  @Prop({ type: [PushFailureSchema], default: [] })
  failures: PushFailure[];

  @Prop({ type: Boolean, default: false })
  isTest: boolean;

  @Prop({ type: Boolean, default: false })
  paused: boolean;

  @Prop({ type: Boolean, default: false })
  usedFallbackZone: boolean;

  @Prop({ type: String, required: true })
  idempotencyKey: string;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  lastUserId: Types.ObjectId | null;

  @Prop({ type: Boolean, default: false })
  cancelRequested: boolean;

  @Prop({ type: String, default: null })
  errorMessage: string | null;

  @Prop({ type: Date, default: null })
  lockedAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type NotificationCampaignDocument =
  HydratedDocument<NotificationCampaign>;
export const NotificationCampaignSchema = SchemaFactory.createForClass(
  NotificationCampaign,
);

NotificationCampaignSchema.index({ idempotencyKey: 1 }, { unique: true });
NotificationCampaignSchema.index({ status: 1, scheduledAt: 1, lockedAt: 1 });
NotificationCampaignSchema.index({ createdAt: -1 });
NotificationCampaignSchema.index({ createdBy: 1, isTest: 1, createdAt: -1 });
