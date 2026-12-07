import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  CrewChatKind,
  CrewChatMessage,
  CrewChatMessageDocument,
} from '../../crew-chat/schemas/crew-chat-message.schema';
import {
  CrewChatOriginal,
  CrewChatOriginalDocument,
} from '../../crew-chat/schemas/crew-chat-original.schema';
import {
  REPORT_EVIDENCE_LOOKBACK_DAYS,
  REPORT_EVIDENCE_MAX_MESSAGES,
  ReportChatEvidence,
  ReportChatEvidenceDocument,
} from '../schemas/report-chat-evidence.schema';

const DAY_MS = 24 * 60 * 60 * 1000;

/** ADM-18b evidence block: one reporter's snapshot. */
export type ChatEvidenceView = {
  reporter_id: string;
  captured_at: string;
  messages: { at: string; text: string; original: string | null }[];
};

/**
 * BF34a #11 · Chat-surface report evidence. At report time, copies the
 * reported Captain's latest crew chat text messages (with the unfiltered
 * original when the filter changed it) so Support can still read them after
 * chat retention. Read only on crew chat; best effort, never fails a report.
 */
@Injectable()
export class ReportEvidenceService {
  private readonly logger = new Logger(ReportEvidenceService.name);

  constructor(
    @InjectModel(ReportChatEvidence.name)
    private readonly evidence: Model<ReportChatEvidenceDocument>,
    @InjectModel(CrewChatMessage.name)
    private readonly messages: Model<CrewChatMessageDocument>,
    @InjectModel(CrewChatOriginal.name)
    private readonly originals: Model<CrewChatOriginalDocument>,
  ) {}

  /**
   * Snapshot for one counted Chat report. `crewId` is the crew chat both
   * Captains share. Returns the number of messages kept (0 = nothing stored).
   */
  async capture(args: {
    caseId: string;
    reporterId: string;
    reportedId: string;
    crewId: string;
    now: Date;
  }): Promise<number> {
    try {
      const since = new Date(
        args.now.getTime() - REPORT_EVIDENCE_LOOKBACK_DAYS * DAY_MS,
      );
      const rows = await this.messages
        .find(
          {
            crewId: new Types.ObjectId(args.crewId),
            userId: new Types.ObjectId(args.reportedId),
            kind: CrewChatKind.TEXT,
            createdAt: { $gte: since, $lte: args.now },
          },
          { _id: 1, text: 1, createdAt: 1 },
        )
        .sort({ createdAt: -1, _id: -1 })
        .limit(REPORT_EVIDENCE_MAX_MESSAGES)
        .lean()
        .exec();
      const texts = rows.filter((r) => typeof r.text === 'string');
      if (texts.length === 0) return 0;

      const originals = await this.originals
        .find(
          { messageId: { $in: texts.map((r) => r._id) } },
          { messageId: 1, text: 1 },
        )
        .lean()
        .exec();
      const byId = new Map(originals.map((o) => [String(o.messageId), o.text]));

      await this.evidence.updateOne(
        {
          caseId: new Types.ObjectId(args.caseId),
          reporterId: new Types.ObjectId(args.reporterId),
        },
        {
          $setOnInsert: {
            reportedId: new Types.ObjectId(args.reportedId),
            crewId: new Types.ObjectId(args.crewId),
            messages: texts.map((r) => ({
              messageId: r._id,
              at: r.createdAt ?? args.now,
              text: r.text as string,
              original: byId.get(String(r._id)) ?? null,
            })),
          },
        },
        { upsert: true },
      );
      return texts.length;
    } catch (error) {
      this.logger.warn(
        `report evidence not stored for case ${args.caseId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return 0;
    }
  }

  /** Every snapshot on a case, newest first (expired ones are gone). */
  async ofCase(caseId: string): Promise<ChatEvidenceView[]> {
    if (!Types.ObjectId.isValid(caseId)) return [];
    const rows = await this.evidence
      .find({ caseId: new Types.ObjectId(caseId) })
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
    return rows.map((r) => ({
      reporter_id: String(r.reporterId),
      captured_at: (r.createdAt ?? new Date(0)).toISOString(),
      messages: (r.messages ?? []).map((m) => ({
        at: new Date(m.at).toISOString(),
        text: m.text,
        original: m.original ?? null,
      })),
    }));
  }
}
