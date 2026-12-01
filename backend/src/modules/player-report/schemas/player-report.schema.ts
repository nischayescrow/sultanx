import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** The fixed reason list (Friend System R27, SOC-10a). */
export enum ReportReason {
  HARASSMENT = 'harassment',
  OFFENSIVE_PROFILE = 'offensive_profile',
  CHEATING = 'cheating',
}

/**
 * M21 round 2 · the crew's own reason list (Ashish 2026-11-23, M21 follow-up
 * #3; Crew System rule still to be written): SOC-14c Report crew and the
 * reasons for removing a crew name. Offensive Crew name is the default.
 */
export enum CrewReportReason {
  OFFENSIVE_CREW_NAME = 'offensive_crew_name',
  IMPERSONATION = 'impersonation',
  SPAM_ADVERTISING = 'spam_advertising',
}

/** A case's reason: a Captain reason on a Captain case, a crew reason on a crew case. */
export type CaseReason = ReportReason | CrewReportReason;

/** Every stored case / report reason (the schema enum, the ADM-18a filter). */
export const CASE_REASONS: readonly CaseReason[] = [
  ...Object.values(ReportReason),
  ...Object.values(CrewReportReason),
];

/**
 * SOC-14c Report crew rows, in board order (canvas 6, 2026-11-23): the crew's
 * own reasons plus Harassment and Cheating, unchanged from the standard list.
 * Remove Crew name stays for the crew's own reasons (isCrewReason).
 */
export const CREW_REPORT_CHOICES: readonly CaseReason[] = [
  ReportReason.HARASSMENT,
  CrewReportReason.OFFENSIVE_CREW_NAME,
  CrewReportReason.IMPERSONATION,
  CrewReportReason.SPAM_ADVERTISING,
  ReportReason.CHEATING,
];

export function isCrewReason(reason: string): reason is CrewReportReason {
  return (Object.values(CrewReportReason) as string[]).includes(reason);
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
 * What a case is about (M21 round 2): a Captain (Friend System R26, SOC-10a)
 * or a Crew (Crew System R18 "Report a Crew", SOC-14c; name, tag or emblem).
 */
export enum ReportTarget {
  PLAYER = 'player',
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
  /**
   * M21 · ADM-18b Remove Username (Customer Support #9), or Remove Crew name
   * on a crew case (round 2).
   */
  NAME_REMOVED = 'name_removed',
}

/**
 * One moderation case = one reported Captain + one reason while it is open
 * (ADM-18a row). Every report on it is a `player_reports` row; human review
 * only, no auto-ban (R29).
 */
@Schema({ collection: 'report_cases', timestamps: true })
export class ReportCase {
  /**
   * The reported Captain. On a crew case it holds the crew id (the same as
   * `crewId`), so the one-open-case-per-reason index covers crews too.
   */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reportedId: Types.ObjectId;

  /** M21 round 2: a Captain (default; every older case) or a Crew. */
  @Prop({ type: String, enum: ReportTarget, default: ReportTarget.PLAYER })
  target: ReportTarget;

  /** The reported crew on a crew case; null on a Captain case. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', default: null })
  crewId: Types.ObjectId | null;

  @Prop({ type: String, enum: [...CASE_REASONS], required: true })
  reason: CaseReason;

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
/** BF34a #10/#11: every case on one Captain / crew (ADM-17b, earlier removals). */
ReportCaseSchema.index(
  { reportedId: 1, status: 1 },
  { name: 'reported_status' },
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

  /** The reported Captain, or the crew id on a crew report (as the case). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reportedId: Types.ObjectId;

  /** The reported crew on a crew report (M21 round 2); null otherwise. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', default: null })
  crewId: Types.ObjectId | null;

  @Prop({ type: String, enum: [...CASE_REASONS], required: true })
  reason: CaseReason;

  @Prop({ type: String, enum: ReportSurface, required: true })
  surface: ReportSurface;

  /** BF34b NEW-2: the match the report is about (match surfaces); null otherwise. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Match', default: null })
  matchId?: Types.ObjectId | null;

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
