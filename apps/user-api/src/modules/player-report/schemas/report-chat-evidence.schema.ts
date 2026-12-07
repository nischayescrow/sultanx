import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { CREW_CHAT_REVIEW_DAYS } from '../../crew-chat/schemas/crew-chat-original.schema';

/**
 * BF34a #11 · Chat System #18: "text kept server-side 7–14 days so reports
 * can be reviewed with the original message". The snapshot lives as long as
 * the chat originals it copies (14 days).
 */
export const REPORT_EVIDENCE_DAYS = CREW_CHAT_REVIEW_DAYS;
/** Bounded snapshot: the reported Captain's latest text messages only. */
export const REPORT_EVIDENCE_MAX_MESSAGES = 10;
/** How far back the snapshot looks (the GDD minimum of 7 days). */
export const REPORT_EVIDENCE_LOOKBACK_DAYS = 7;

/** One reported chat message, copied at report time. */
export class ReportChatEvidenceMessage {
  /** The crew chat message id. */
  messageId: Types.ObjectId;
  /** When it was sent. */
  at: Date;
  /** What members saw (filtered). */
  text: string;
  /** The unfiltered text, only when the filter changed it; else null. */
  original: string | null;
}

/**
 * The reported Captain's chat messages as they were when one reporter filed
 * a Chat-surface report (ADM-18b evidence). One row per case and reporter.
 */
@Schema({
  collection: 'report_chat_evidence',
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
})
export class ReportChatEvidence {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'ReportCase', required: true })
  caseId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reporterId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reportedId: Types.ObjectId;

  /** The crew chat both Captains share. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Crew', required: true })
  crewId: Types.ObjectId;

  @Prop({
    type: [
      {
        _id: false,
        messageId: { type: SchemaTypes.ObjectId, required: true },
        at: { type: Date, required: true },
        text: { type: String, required: true },
        original: { type: String, default: null },
      },
    ],
    default: [],
  })
  messages: ReportChatEvidenceMessage[];

  createdAt?: Date;
}

export type ReportChatEvidenceDocument = HydratedDocument<ReportChatEvidence>;
export const ReportChatEvidenceSchema =
  SchemaFactory.createForClass(ReportChatEvidence);

ReportChatEvidenceSchema.index(
  { caseId: 1, reporterId: 1 },
  { unique: true, name: 'evidence_case_reporter_unique' },
);
ReportChatEvidenceSchema.index(
  { createdAt: 1 },
  {
    expireAfterSeconds: REPORT_EVIDENCE_DAYS * 24 * 60 * 60,
    name: 'report_chat_evidence_ttl_14d',
  },
);
