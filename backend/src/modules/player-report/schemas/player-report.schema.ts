import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** The fixed reason list (Friend System R27, SOC-10a). */
export enum ReportReason {
  HARASSMENT = 'harassment',
  OFFENSIVE_PROFILE = 'offensive_profile',
  CHEATING = 'cheating',
}

/**
 * Where the Mini-Card was opened (Friend System R26; ADM-18 "From" / "Where").
 * `chat` and `crew` arrive with M11.
 */
export enum ReportSurface {
  SEARCH = 'search',
  FRIEND_LIST = 'friend_list',
  RECENT = 'recent',
  ROOM = 'room',
  MATCH_PLAYERS = 'match_players',
  POST_MATCH = 'post_match',
  LEADERBOARD = 'leaderboard',
  PROFILE = 'profile',
  CHAT = 'chat',
  CREW = 'crew',
}

/**
 * Case states: Open, Dismissed and Suspended (M13 ADM-18b Suspend). Other
 * case states and Remove Username stay GDD gaps (M21, user 2026-10-26).
 */
export enum ReportCaseStatus {
  OPEN = 'open',
  DISMISSED = 'dismissed',
  SUSPENDED = 'suspended',
  /** M21 · ADM-18b Remove Username (Customer Support #9). */
  NAME_REMOVED = 'name_removed',
}

/**
 * One moderation case = one reported Captain + one reason while it is open
 * (ADM-18a row). Every report on it is a `player_reports` row; human review
 * only, no auto-ban (R29).
 */
@Schema({ collection: 'report_cases', timestamps: true })
export class ReportCase {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reportedId: Types.ObjectId;

  @Prop({ type: String, enum: ReportReason, required: true })
  reason: ReportReason;

  @Prop({
    type: String,
    enum: ReportCaseStatus,
    default: ReportCaseStatus.OPEN,
  })
  status: ReportCaseStatus;

  /** Distinct reporters on this case. */
  @Prop({ type: Number, default: 0, min: 0 })
  reportCount: number;

  /** Surfaces the reports came from (ADM-18a "From"). */
  @Prop({ type: [String], default: [] })
  surfaces: string[];

  @Prop({ type: Date, required: true })
  firstReportedAt: Date;

  @Prop({ type: Date, required: true })
  lastReportedAt: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  reviewedBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt: Date | null;

  @Prop({ type: String, default: null, maxlength: 1000 })
  note: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ReportCaseDocument = HydratedDocument<ReportCase>;
export const ReportCaseSchema = SchemaFactory.createForClass(ReportCase);

/** At most one open case per Captain and reason. */
ReportCaseSchema.index(
  { reportedId: 1, reason: 1 },
  {
    unique: true,
    partialFilterExpression: { status: ReportCaseStatus.OPEN },
    name: 'open_case_per_player_reason',
  },
);
/** ADM-18a queue: open first, oldest first. */
ReportCaseSchema.index(
  { status: 1, reason: 1, firstReportedAt: 1 },
  { name: 'queue_status_reason_oldest' },
);

/** One player's report on a case (ADM-18b "Reports" table). */
@Schema({ collection: 'player_reports', timestamps: true })
export class PlayerReport {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'ReportCase', required: true })
  caseId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reporterId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reportedId: Types.ObjectId;

  @Prop({ type: String, enum: ReportReason, required: true })
  reason: ReportReason;

  @Prop({ type: String, enum: ReportSurface, required: true })
  surface: ReportSurface;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerReportDocument = HydratedDocument<PlayerReport>;
export const PlayerReportSchema = SchemaFactory.createForClass(PlayerReport);

/** A Captain counts once per case; a repeat report is a no-op. */
PlayerReportSchema.index(
  { caseId: 1, reporterId: 1 },
  { unique: true, name: 'case_reporter_unique' },
);
PlayerReportSchema.index({ reporterId: 1 }, { name: 'reporter_1' });
