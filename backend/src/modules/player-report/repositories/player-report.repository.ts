import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlayerReport,
  PlayerReportDocument,
  ReportCase,
  ReportCaseDocument,
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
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

  /** The open case for this Captain and reason, created on first report. */
  async openCase(
    reportedId: string,
    reason: ReportReason,
    now: Date,
  ): Promise<MongoEntity<ReportCase>> {
    const filter = {
      reportedId: new Types.ObjectId(reportedId),
      reason,
      status: ReportCaseStatus.OPEN,
    };
    try {
      return await this.cases
        .findOneAndUpdate(
          filter,
          { $setOnInsert: { firstReportedAt: now, lastReportedAt: now } },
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
    reason: ReportReason;
    surface: ReportSurface;
    now: Date;
  }): Promise<boolean> {
    try {
      await this.reports.create({
        caseId: new Types.ObjectId(args.caseId),
        reporterId: new Types.ObjectId(args.reporterId),
        reportedId: new Types.ObjectId(args.reportedId),
        reason: args.reason,
        surface: args.surface,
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
    reason?: ReportReason;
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

  async countOpenCases(): Promise<number> {
    return this.cases.countDocuments({ status: ReportCaseStatus.OPEN });
  }
}
