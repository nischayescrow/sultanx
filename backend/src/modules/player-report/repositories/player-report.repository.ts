import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlayerReport,
  PlayerReportDocument,
  ReportCase,
  ReportCaseDocument,
  ReportCaseStatus,
  CaseReason,
  ReportSurface,
  ReportTarget,
} from '../schemas/player-report.schema';
import { MongoEntity } from '@/types/common.type';

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class PlayerReportRepository {
  constructor(
    @InjectModel(ReportCase.name)
    private readonly cases: Model<ReportCaseDocument>,
    @InjectModel(PlayerReport.name)
    private readonly reports: Model<PlayerReportDocument>,
  ) {}

  /**
   * The open case for this Captain (or crew, `target` CREW: `reportedId` is
   * the crew id) and reason, created on first report.
   */
  async openCase(
    reportedId: string,
    reason: CaseReason,
    now: Date,
    target: ReportTarget = ReportTarget.PLAYER,
  ): Promise<MongoEntity<ReportCase>> {
    const filter = {
      reportedId: new Types.ObjectId(reportedId),
      reason,
      status: ReportCaseStatus.OPEN,
    };
    const crewId =
      target === ReportTarget.CREW ? new Types.ObjectId(reportedId) : null;
    try {
      return await this.cases
        .findOneAndUpdate(
          filter,
          {
            $setOnInsert: {
              target,
              crewId,
              firstReportedAt: now,
              lastReportedAt: now,
            },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean()
        .orFail();
    } catch (error) {
      // Two first reports at once: the other insert won the unique index.
      if (!isDuplicateKey(error)) throw error;
      return await this.cases.findOne(filter).lean().orFail();
    }
  }

  /** False when this Captain already reported on the case. */
  async addReport(args: {
    caseId: string;
    reporterId: string;
    reportedId: string;
    /** Set on a crew report (M21 round 2): the same id as `reportedId`. */
    crewId?: string | null;
    reason: CaseReason;
    surface: ReportSurface;
    /** BF34b NEW-2: the reported match (match surfaces only). */
    matchId?: string | null;
    now: Date;
  }): Promise<boolean> {
    try {
      await this.reports.create({
        caseId: new Types.ObjectId(args.caseId),
        reporterId: new Types.ObjectId(args.reporterId),
        reportedId: new Types.ObjectId(args.reportedId),
        crewId: args.crewId ? new Types.ObjectId(args.crewId) : null,
        reason: args.reason,
        surface: args.surface,
        matchId: args.matchId ? new Types.ObjectId(args.matchId) : null,
      });
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
    await this.cases.updateOne(
      { _id: new Types.ObjectId(args.caseId) },
      {
        $inc: { reportCount: 1 },
        $set: { lastReportedAt: args.now },
        $addToSet: { surfaces: args.surface },
      },
    );
    return true;
  }

  async listCases(args: {
    status?: ReportCaseStatus;
    reason?: CaseReason;
    skip: number;
    limit: number;
  }): Promise<{ rows: MongoEntity<ReportCase>[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (args.status) filter.status = args.status;
    if (args.reason) filter.reason = args.reason;
    const [rows, total] = await Promise.all([
      this.cases
        .find(filter)
        .sort({ firstReportedAt: 1, _id: 1 })
        .skip(args.skip)
        .limit(args.limit)
        .lean(),
      this.cases.countDocuments(filter),
    ]);
    return { rows, total };
  }

  async findCase(caseId: string): Promise<MongoEntity<ReportCase> | null> {
    if (!Types.ObjectId.isValid(caseId)) return null;
    return this.cases.findById(caseId).lean();
  }

  async reportsOfCase(caseId: string): Promise<MongoEntity<PlayerReport>[]> {
    return this.reports
      .find({ caseId: new Types.ObjectId(caseId) })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
  }

  /** Open → Dismissed; null when the case is not open any more. */
  async dismiss(
    caseId: string,
    reviewerId: string,
    note: string | null,
    now: Date,
  ): Promise<MongoEntity<ReportCase> | null> {
    return this.close(
      caseId,
      ReportCaseStatus.DISMISSED,
      reviewerId,
      note,
      now,
    );
  }

  /** Open → `status`; null when the case is not open any more. */
  async close(
    caseId: string,
    status:
      | ReportCaseStatus.DISMISSED
      | ReportCaseStatus.SUSPENDED
      | ReportCaseStatus.NAME_REMOVED,
    reviewerId: string,
    note: string | null,
    now: Date,
  ): Promise<MongoEntity<ReportCase> | null> {
    if (!Types.ObjectId.isValid(caseId)) return null;
    return this.cases
      .findOneAndUpdate(
        { _id: new Types.ObjectId(caseId), status: ReportCaseStatus.OPEN },
        {
          $set: {
            status,
            reviewedBy: new Types.ObjectId(reviewerId),
            reviewedAt: now,
            note,
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /**
   * Name removed → Open again, only when this reviewer closed it (Remove
   * Username closes first, then renames; a failed rename takes it back).
   */
  async reopenNameRemoved(
    caseId: string,
    reviewerId: string,
  ): Promise<boolean> {
    if (!Types.ObjectId.isValid(caseId)) return false;
    const res = await this.cases.updateOne(
      {
        _id: new Types.ObjectId(caseId),
        status: ReportCaseStatus.NAME_REMOVED,
        reviewedBy: new Types.ObjectId(reviewerId),
      },
      {
        $set: {
          status: ReportCaseStatus.OPEN,
          reviewedBy: null,
          reviewedAt: null,
          note: null,
        },
      },
    );
    return res.modifiedCount === 1;
  }

  async countOpenCases(): Promise<number> {
    return this.cases.countDocuments({ status: ReportCaseStatus.OPEN });
  }

  /**
   * BF34a #11: cases on the same Captain (or crew id) closed as Name
   * removed, other than `exceptCaseId`.
   */
  async countNameRemoved(
    reportedId: string,
    exceptCaseId: string,
  ): Promise<number> {
    if (!Types.ObjectId.isValid(reportedId)) return 0;
    return this.cases.countDocuments({
      reportedId: new Types.ObjectId(reportedId),
      status: ReportCaseStatus.NAME_REMOVED,
      _id: { $ne: new Types.ObjectId(exceptCaseId) },
    });
  }

  /** BF34a #10: open cases on one Captain + the latest cases of any state. */
  async casesAgainst(
    reportedId: string,
    limit: number,
  ): Promise<{ open: number; recent: MongoEntity<ReportCase>[] }> {
    const id = new Types.ObjectId(reportedId);
    const filter = { reportedId: id, target: { $ne: ReportTarget.CREW } };
    const [open, recent] = await Promise.all([
      this.cases.countDocuments({ ...filter, status: ReportCaseStatus.OPEN }),
      this.cases
        .find(filter)
        .sort({ lastReportedAt: -1, _id: -1 })
        .limit(limit)
        .lean(),
    ]);
    return { open, recent };
  }

  /**
   * SX-73 · Customer Support #22: the Captain cases about one Captain for the
   * Captain's history, newest report first; `before` pages back on
   * `firstReportedAt` (when the case was filed).
   */
  async casesForHistory(
    reportedId: string,
    page: { limit: number; before?: Date },
  ): Promise<MongoEntity<ReportCase>[]> {
    const filter: Record<string, unknown> = {
      reportedId: new Types.ObjectId(reportedId),
      target: { $ne: ReportTarget.CREW },
    };
    if (page.before) filter.firstReportedAt = { $lt: page.before };
    return this.cases
      .find(filter)
      .sort({ firstReportedAt: -1, _id: -1 })
      .limit(page.limit)
      .lean();
  }
}
