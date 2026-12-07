import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum CampaignStatus {
  DRAFT = 'draft',
  IN_REVIEW = 'in_review',
  /** Approved and waiting for its schedule. */
  SCHEDULED = 'scheduled',
  RUNNING = 'running',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

/** `push` = catalog push (+ its Inbox leg); `inbox` = Inbox-only admin notice (ADM-22). */
export enum CampaignChannel {
  PUSH = 'push',
  INBOX = 'inbox',
}

export enum CampaignRepeat {
  DAILY = 'daily',
  WEEKLY = 'weekly',
}

/** Copy snapshot of one A/B variant, taken from the approved templates on save. */
export interface CampaignCopy {
  variant: string;
  template_en: string | null;
  template_ar: string | null;
  title_en: string;
  body_en: string;
  cta_en: string;
  title_ar: string | null;
  body_ar: string | null;
  cta_ar: string | null;
  image_url: string | null;
}

export interface CampaignSchedule {
  mode: 'once' | 'recurring';
  /** Send at the slot in each Captain's local time (bucketed by zone). */
  local_time: boolean;
  /** One-shot server-clock instant (local_time false). */
  at: string | null;
  /** One-shot local date `YYYY-MM-DD` (local_time true). */
  day: string | null;
  /** `HH:MM` local slot (local_time true, or recurring). */
  slot: string | null;
  repeat: CampaignRepeat | null;
  /** ISO weekday 1 = Monday … 7 = Sunday (weekly). */
  weekday: number | null;
  /** Recurring: last local date it runs (inclusive); null = until stopped. */
  until: string | null;
}

export interface CampaignApproval {
  by: string;
  role: number;
  at: Date;
  comment: string | null;
}

/**
 * Admin campaigns (Data Model `campaigns`, ADM-22/24/25): one NT, a
 * segment, A/B split, a permanent holdout and a schedule. Approval by ADMIN
 * or LEAD with a password re-check; two different approvers at 100k+.
 * The send service enforces every guardrail; campaigns cannot exceed them.
 */
@Schema({ collection: 'notif_campaigns', timestamps: false, versionKey: false })
export class NotifCampaign {
  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, required: true })
  nt: string;

  @Prop({ type: String, enum: CampaignChannel, default: CampaignChannel.PUSH })
  channel: CampaignChannel;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  copies: CampaignCopy[];

  /** Percent of the audience on variant B (null = no A/B). */
  @Prop({ type: Number, default: null })
  splitPercent: number | null;

  /**
   * BF14: an LY-05 test (EX-034 / EX-035) that picks each Captain's copy
   * arm instead of `splitPercent` (null = no test; older rows lack it).
   */
  @Prop({ type: String, default: null })
  expId?: string | null;

  /** Permanent holdout share (GDD 5 %). */
  @Prop({ type: Number, default: 5 })
  holdoutPercent: number;

  /** Values for the copy variables (`{drop_name}` …). */
  @Prop({ type: SchemaTypes.Mixed, default: {} })
  vars: Record<string, string>;

  /** Inbox-only notice text. */
  @Prop({ type: SchemaTypes.Mixed, default: null })
  notice: { en: string; ar: string | null } | null;

  @Prop({ type: String, default: null })
  deeplink: string | null;

  @Prop({ type: String, required: true })
  segmentId: string;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  schedule: CampaignSchedule;

  @Prop({ type: String, enum: CampaignStatus, default: CampaignStatus.DRAFT })
  status: CampaignStatus;

  /** Audience count at submit; 100k+ needs two approvers. */
  @Prop({ type: Number, default: null })
  audienceSize: number | null;

  @Prop({ type: Number, default: 1 })
  approvalsNeeded: number;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  approvals: CampaignApproval[];

  @Prop({ type: String, default: null })
  reviewComment: string | null;

  @Prop({ type: String, default: null })
  pauseReason: string | null;

  /** Next local date (or instant) the scheduler owes a run; null when done. */
  @Prop({ type: Date, default: null })
  nextRunAt: Date | null;

  @Prop({ type: SchemaTypes.Mixed, default: {} })
  counters: Record<string, number>;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  updatedBy: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;

  @Prop({ type: Date, required: true })
  updatedAt: Date;
}

export type NotifCampaignDocument = HydratedDocument<NotifCampaign>;

export const NotifCampaignSchema = SchemaFactory.createForClass(NotifCampaign);

NotifCampaignSchema.index(
  { status: 1, nextRunAt: 1 },
  { name: 'status_1_nextRunAt_1' },
);
NotifCampaignSchema.index({ createdAt: -1 }, { name: 'createdAt_-1' });
