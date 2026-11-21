import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserService } from '../user/user.service';
import { ClockService } from '../clock/clock.service';
import { PlayerReportRepository } from './repositories/player-report.repository';
import {
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
} from './schemas/player-report.schema';
import {
  ReportCaseDetail,
  ReportCaseRow,
  ReportPlayerRef,
} from './types/player-report.types';

export const REPORT_SELF = 'REPORT_SELF';
export const PLAYER_NOT_FOUND = 'PLAYER_NOT_FOUND';
export const CASE_NOT_FOUND = 'CASE_NOT_FOUND';
export const CASE_NOT_OPEN = 'CASE_NOT_OPEN';

/**
 * Player reports → moderation queue (Friend System R26–R29, SOC-10, ADM-18).
 * One open case per reported Captain and reason; each Captain counts once per
 * case. Human review only: nothing here changes the reported account.
 */
@Injectable()
export class PlayerReportService {
  constructor(
    private readonly repo: PlayerReportRepository,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly clock: ClockService,
  ) {}

  /** `POST /reports`. A repeat report on the same open case is accepted and not counted again. */
  async submit(
    reporterId: string,
    playerId: string,
    reason: ReportReason,
    surface: ReportSurface,
  ): Promise<{ data: { case_id: string; counted: boolean } }> {
    const target = await this.users.findUserByPlayerId(playerId, { _id: 1 });
    if (!target?._id) {
      throw new NotFoundException({
        code: PLAYER_NOT_FOUND,
        message: 'No player found.',
      });
    }
    const reportedId = String(target._id);
    if (reportedId === reporterId) {
      throw new BadRequestException({
        code: REPORT_SELF,
        message: 'You cannot report yourself.',
      });
    }

    const now = this.clock.now();
    const kase = await this.repo.openCase(reportedId, reason, now);
    const counted = await this.repo.addReport({
      caseId: String(kase._id),
      reporterId,
      reportedId,
      reason,
      surface,
      now,
    });
    return { data: { case_id: String(kase._id), counted } };
  }

  /** ADM-18a: the queue, oldest first. */
  async listCases(args: {
    status?: ReportCaseStatus;
    reason?: ReportReason;
    page: number;
    limit: number;
  }): Promise<{ data: ReportCaseRow[]; total: number; open: number }> {
    const { rows, total } = await this.repo.listCases({
      status: args.status,
      reason: args.reason,
      skip: (args.page - 1) * args.limit,
      limit: args.limit,
    });
    const [players, open] = await Promise.all([
      this.playerRefs(rows.map((r) => String(r.reportedId))),
      this.repo.countOpenCases(),
    ]);
    return {
      data: rows.map((r) => ({
        case_id: String(r._id),
        reason: r.reason,
        reported: players.get(String(r.reportedId)) ?? this.unknownRef(),
        reports: r.reportCount,
        surfaces: r.surfaces ?? [],
        oldest_at: r.firstReportedAt.toISOString(),
        latest_at: r.lastReportedAt.toISOString(),
        status: r.status,
      })),
      total,
      open,
    };
  }

  /** ADM-18b: one case with every report on it. */
  async getCase(caseId: string): Promise<{ data: ReportCaseDetail }> {
    const kase = await this.repo.findCase(caseId);
    if (!kase) throw this.caseNotFound();
    const reports = await this.repo.reportsOfCase(caseId);
    const ids = [
      String(kase.reportedId),
      ...reports.map((r) => String(r.reporterId)),
      ...(kase.reviewedBy ? [String(kase.reviewedBy)] : []),
    ];
    const players = await this.playerRefs(ids);
    return {
      data: {
        case_id: String(kase._id),
        reason: kase.reason,
        status: kase.status,
        reported: players.get(String(kase.reportedId)) ?? this.unknownRef(),
        reports: reports.map((r) => ({
          reporter: players.get(String(r.reporterId)) ?? this.unknownRef(),
          surface: r.surface,
          created_at: (r.createdAt ?? kase.firstReportedAt).toISOString(),
        })),
        oldest_at: kase.firstReportedAt.toISOString(),
        latest_at: kase.lastReportedAt.toISOString(),
        reviewed_at: kase.reviewedAt ? kase.reviewedAt.toISOString() : null,
        note: kase.note ?? null,
      },
    };
  }

  /** ADM-18b Dismiss: closes the case with no action on the account. */
  async dismiss(
    caseId: string,
    reviewerId: string,
    note: string | undefined,
  ): Promise<{ data: ReportCaseDetail }> {
    const done = await this.repo.dismiss(
      caseId,
      reviewerId,
      note?.trim() || null,
      this.clock.now(),
    );
    if (!done) {
      const exists = await this.repo.findCase(caseId);
      if (!exists) throw this.caseNotFound();
      throw new BadRequestException({
        code: CASE_NOT_OPEN,
        message: 'This case is already closed.',
      });
    }
    return this.getCase(caseId);
  }

  /**
   * M13 ADM-18b Suspend, case side: Open → Suspended. Returns the reported
   * account and reason; the suspension itself lives in the support module.
   */
  async closeAsSuspended(
    caseId: string,
    reviewerId: string,
    note: string | null,
  ): Promise<{ reportedId: string; reason: ReportReason }> {
    const done = await this.repo.close(
      caseId,
      ReportCaseStatus.SUSPENDED,
      reviewerId,
      note,
      this.clock.now(),
    );
    if (!done) {
      const exists = await this.repo.findCase(caseId);
      if (!exists) throw this.caseNotFound();
      throw new BadRequestException({
        code: CASE_NOT_OPEN,
        message: 'This case is already closed.',
      });
    }
    return { reportedId: String(done.reportedId), reason: done.reason };
  }

  /**
   * M21 ADM-18b Remove Username, case side: Open → Name removed. The rename
   * and the free card live in the support module (`SupportRenameService`).
   */
  async closeAsNameRemoved(
    caseId: string,
    reviewerId: string,
    note: string | null,
  ): Promise<void> {
    const done = await this.repo.close(
      caseId,
      ReportCaseStatus.NAME_REMOVED,
      reviewerId,
      note,
      this.clock.now(),
    );
    if (!done) {
      const exists = await this.repo.findCase(caseId);
      if (!exists) throw this.caseNotFound();
      throw new BadRequestException({
        code: CASE_NOT_OPEN,
        message: 'This case is already closed.',
      });
    }
  }

  /** Reported account + reason + report count of an open case (ADM-18b). */
  async openCase(
    caseId: string,
  ): Promise<{ reportedId: string; reason: ReportReason }> {
    const kase = await this.repo.findCase(caseId);
    if (!kase) throw this.caseNotFound();
    if (kase.status !== ReportCaseStatus.OPEN) {
      throw new BadRequestException({
        code: CASE_NOT_OPEN,
        message: 'This case is already closed.',
      });
    }
    return { reportedId: String(kase.reportedId), reason: kase.reason };
  }

  /** ADM-20 linked flags: the case behind a suspension. */
  async caseSummary(caseId: string): Promise<{
    case_id: string;
    reports: number;
    status: ReportCaseStatus;
  } | null> {
    const kase = await this.repo.findCase(caseId);
    if (!kase) return null;
    return {
      case_id: String(kase._id),
      reports: kase.reportCount,
      status: kase.status,
    };
  }

  /** Player ID and Username per Mongo id, including suspended accounts. */
  private async playerRefs(
    userIds: string[],
  ): Promise<Map<string, ReportPlayerRef>> {
    const unique = [...new Set(userIds)];
    const map = new Map<string, ReportPlayerRef>();
    if (unique.length === 0) return map;
    const cards = await this.users.getProfilesByMongoUserId(unique);
    for (const [userId, card] of cards) {
      map.set(userId, { player_id: card.id, username: card.first_name });
    }
    return map;
  }

  private unknownRef(): ReportPlayerRef {
    return { player_id: null, username: null };
  }

  private caseNotFound(): NotFoundException {
    return new NotFoundException({
      code: CASE_NOT_FOUND,
      message: 'Report case not found.',
    });
  }
}
