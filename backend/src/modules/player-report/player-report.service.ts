import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { UserService } from '../user/user.service';
import { ClockService } from '../clock/clock.service';
import { CrewService } from '../crew/crew.service';
import { MongoEntity } from '@/types/common.type';
import { PlayerReportRepository } from './repositories/player-report.repository';
import {
  CaseReason,
  ReportCase,
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
  ReportTarget,
} from './schemas/player-report.schema';
import {
  PlayerReportSummary,
  ReportCaseDetail,
  ReportCaseRow,
  ReportCrewRef,
  ReportPlayerRef,
} from './types/player-report.types';
import { ReportEvidenceService } from './services/report-evidence.service';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { auditPlayerDecision } from './moderation-audit';

/** BF34a #10: how many recent cases ADM-17b lists. */
const RECENT_CASES = 10;

export const REPORT_SELF = 'REPORT_SELF';
export const PLAYER_NOT_FOUND = 'PLAYER_NOT_FOUND';
export const CASE_NOT_FOUND = 'CASE_NOT_FOUND';
export const CASE_NOT_OPEN = 'CASE_NOT_OPEN';
export const CREW_NOT_FOUND = 'CREW_NOT_FOUND';
export const REPORT_OWN_CREW = 'REPORT_OWN_CREW';
/** A Captain action (Suspend, Remove Username) on a crew case. */
export const CASE_IS_CREW = 'CASE_IS_CREW';
/** A crew action (Remove Crew name) on a Captain case. */
export const CASE_NOT_CREW = 'CASE_NOT_CREW';

/** Older cases have no `target`: they are all Captain cases. */
function isCrewCase(kase: Pick<ReportCase, 'target'>): boolean {
  return kase.target === ReportTarget.CREW;
}

/**
 * Player reports → moderation queue (Friend System R26–R29, SOC-10, ADM-18).
 * One open case per reported Captain and reason; each Captain counts once per
 * case. Human review only: nothing here changes the reported account.
 */
/** BF34b NEW-2: surfaces where a report can name its match. */
const MATCH_SURFACES: ReadonlySet<ReportSurface> = new Set([
  ReportSurface.MATCH_PLAYERS,
  ReportSurface.POST_MATCH,
]);

@Injectable()
export class PlayerReportService {
  constructor(
    private readonly repo: PlayerReportRepository,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly clock: ClockService,
    @Inject(forwardRef(() => CrewService))
    private readonly crews: CrewService,
    private readonly evidence: ReportEvidenceService,
    @Optional() private readonly audit?: AdminAuditService,
  ) {}

  /** `POST /reports`. A repeat report on the same open case is accepted and not counted again. */
  async submit(
    reporterId: string,
    playerId: string,
    reason: ReportReason,
    surface: ReportSurface,
    matchId?: string | null,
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
      // BF34b NEW-2: kept only on a Cheating report from a match surface
      // (QA-FR B5: the only reason the exploit % reads).
      matchId:
        reason === ReportReason.CHEATING && MATCH_SURFACES.has(surface)
          ? (matchId ?? null)
          : null,
      now,
    });
    if (counted && surface === ReportSurface.CHAT) {
      await this.captureChat(String(kase._id), reporterId, reportedId, now);
    }
    return { data: { case_id: String(kase._id), counted } };
  }

  /**
   * BF34a #11: a counted Chat report keeps the reported Captain's latest
   * crew chat messages as evidence, when both Captains share that crew.
   * Best effort: the report stands even when nothing is stored.
   */
  private async captureChat(
    caseId: string,
    reporterId: string,
    reportedId: string,
    now: Date,
  ): Promise<void> {
    try {
      const [mine, theirs] = await Promise.all([
        this.crews.crewIdOf(reporterId),
        this.crews.crewIdOf(reportedId),
      ]);
      if (!mine || mine !== theirs) return;
      await this.evidence.capture({
        caseId,
        reporterId,
        reportedId,
        crewId: mine,
        now,
      });
    } catch {
      // capture() logs its own failures; a crew lookup failure stores nothing.
    }
  }

  /**
   * BF34a #10 · ADM-17b: open cases on this Captain + the latest cases of
   * any state (Captain cases only).
   */
  async playerSummary(userId: string): Promise<PlayerReportSummary> {
    const { open, recent } = await this.repo.casesAgainst(userId, RECENT_CASES);
    return {
      open_cases: open,
      recent: recent.map((r) => ({
        case_id: String(r._id),
        reason: r.reason,
        status: r.status,
        reports: r.reportCount,
        latest_at: r.lastReportedAt.toISOString(),
      })),
    };
  }

  /**
   * SX-73 · Customer Support #22 ("reports" in the Captain's history): one
   * row per report case about this Captain, at the time it was filed, with
   * its reason, number of reports and current state.
   */
  async historyCases(
    userId: string,
    page: { limit: number; before?: Date },
  ): Promise<
    {
      case_id: string;
      reason: string;
      status: string;
      reports: number;
      filed_at: Date;
      reviewed_by: string | null;
    }[]
  > {
    const rows = await this.repo.casesForHistory(userId, page);
    return rows.map((r) => ({
      case_id: String(r._id),
      reason: r.reason,
      status: r.status,
      reports: r.reportCount,
      filed_at: r.firstReportedAt,
      reviewed_by: r.reviewedBy ? String(r.reviewedBy) : null,
    }));
  }

  /**
   * `POST /reports/crew` (M21 round 2): SOC-14c Send report. Crew System R18
   * "Report a Crew": name, tag or emblem through the standard Report flow, so
   * the same queue, one open case per crew and reason; the reasons are the
   * SOC-14c rows (CREW_REPORT_CHOICES: the crew's own list, Ashish
   * 2026-11-23, plus Harassment and Cheating). As with REPORT_SELF, a member
   * cannot report their own crew.
   */
  async submitCrew(
    reporterId: string,
    crewId: string,
    reason: CaseReason,
  ): Promise<{ data: { case_id: string; counted: boolean } }> {
    const crew = await this.crews.findRecord(crewId);
    if (!crew) {
      throw new NotFoundException({
        code: CREW_NOT_FOUND,
        message: 'No crew found.',
      });
    }
    if ((await this.crews.crewIdOf(reporterId)) === crewId) {
      throw new BadRequestException({
        code: REPORT_OWN_CREW,
        message: 'You cannot report your own crew.',
      });
    }

    const now = this.clock.now();
    const kase = await this.repo.openCase(
      crewId,
      reason,
      now,
      ReportTarget.CREW,
    );
    const counted = await this.repo.addReport({
      caseId: String(kase._id),
      reporterId,
      reportedId: crewId,
      crewId,
      reason,
      surface: ReportSurface.CREW,
      now,
    });
    return { data: { case_id: String(kase._id), counted } };
  }

  /** ADM-18a: the queue, oldest first. */
  async listCases(args: {
    status?: ReportCaseStatus;
    reason?: CaseReason;
    page: number;
    limit: number;
  }): Promise<{ data: ReportCaseRow[]; total: number; open: number }> {
    const { rows, total } = await this.repo.listCases({
      status: args.status,
      reason: args.reason,
      skip: (args.page - 1) * args.limit,
      limit: args.limit,
    });
    const [players, crews, open] = await Promise.all([
      this.playerRefs(
        rows.filter((r) => !isCrewCase(r)).map((r) => String(r.reportedId)),
      ),
      this.crewRefs(rows.filter(isCrewCase).map((r) => String(r.reportedId))),
      this.repo.countOpenCases(),
    ]);
    return {
      data: rows.map((r) => ({
        case_id: String(r._id),
        reason: r.reason,
        ...this.subject(r, players, crews),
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
    const crewCase = isCrewCase(kase);
    const ids = [
      ...(crewCase ? [] : [String(kase.reportedId)]),
      ...reports.map((r) => String(r.reporterId)),
      ...(kase.reviewedBy ? [String(kase.reviewedBy)] : []),
    ];
    const [players, crews, evidence, earlierRemovals] = await Promise.all([
      this.playerRefs(ids),
      this.crewRefs(crewCase ? [String(kase.reportedId)] : []),
      crewCase ? Promise.resolve([]) : this.evidence.ofCase(caseId),
      this.repo.countNameRemoved(String(kase.reportedId), String(kase._id)),
    ]);
    const subject = this.subject(kase, players, crews);
    return {
      data: {
        case_id: String(kase._id),
        reason: kase.reason,
        status: kase.status,
        target: subject.target,
        reported: subject.reported,
        crew: subject.crew,
        reports: reports.map((r) => ({
          reporter: players.get(String(r.reporterId)) ?? this.unknownRef(),
          surface: r.surface,
          created_at: (r.createdAt ?? kase.firstReportedAt).toISOString(),
        })),
        oldest_at: kase.firstReportedAt.toISOString(),
        latest_at: kase.lastReportedAt.toISOString(),
        reviewed_at: kase.reviewedAt ? kase.reviewedAt.toISOString() : null,
        note: kase.note ?? null,
        chat_evidence: evidence.map((e) => ({
          reporter: players.get(e.reporter_id) ?? this.unknownRef(),
          captured_at: e.captured_at,
          messages: e.messages,
        })),
        earlier_removals: earlierRemovals,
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
    const out = await this.getCase(caseId);
    // Row 33: a Captain case's decision is filed under the Captain (a crew case has none).
    await auditPlayerDecision(this.audit, out.data.reported.player_id);
    return out;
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
    // Only Captain cases reach Suspend (openCase refuses crew cases first).
    return {
      reportedId: String(done.reportedId),
      reason: done.reason as ReportReason,
    };
  }

  /**
   * M21 ADM-18b Remove Username, case side: Open → Name removed. The rename
   * lives in the support module (`SupportRenameService`).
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

  /**
   * Takes back `closeAsNameRemoved` when the rename after it failed (only the
   * same reviewer's close). Best effort: false when the case moved on.
   */
  async reopenNameRemoved(
    caseId: string,
    reviewerId: string,
  ): Promise<boolean> {
    return this.repo.reopenNameRemoved(caseId, reviewerId);
  }

  /**
   * Reported account + reason of an open Captain case (ADM-18b Suspend and
   * Remove Username). A crew case is refused: there is no account to act on.
   */
  async openCase(
    caseId: string,
  ): Promise<{ reportedId: string; reason: ReportReason }> {
    const kase = await this.findOpenCase(caseId);
    if (isCrewCase(kase)) {
      throw new BadRequestException({
        code: CASE_IS_CREW,
        message: 'This is a crew report: Dismiss or Remove Crew name.',
      });
    }
    // A Captain case holds a Captain reason (submit takes ReportReason only).
    return {
      reportedId: String(kase.reportedId),
      reason: kase.reason as ReportReason,
    };
  }

  /** Reported crew + reason of an open crew case (ADM-18b Remove Crew name). */
  async openCrewCase(
    caseId: string,
  ): Promise<{ crewId: string; reason: CaseReason }> {
    const kase = await this.findOpenCase(caseId);
    if (!isCrewCase(kase)) {
      throw new BadRequestException({
        code: CASE_NOT_CREW,
        message: 'This report is about a Captain, not a crew.',
      });
    }
    return { crewId: String(kase.reportedId), reason: kase.reason };
  }

  private async findOpenCase(caseId: string): Promise<MongoEntity<ReportCase>> {
    const kase = await this.repo.findCase(caseId);
    if (!kase) throw this.caseNotFound();
    if (kase.status !== ReportCaseStatus.OPEN) {
      throw new BadRequestException({
        code: CASE_NOT_OPEN,
        message: 'This case is already closed.',
      });
    }
    return kase;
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

  /** Crew ID, name and tag per crew id (M21 round 2); a disbanded crew is missing. */
  private async crewRefs(
    crewIds: string[],
  ): Promise<Map<string, ReportCrewRef>> {
    const unique = [...new Set(crewIds)];
    const map = new Map<string, ReportCrewRef>();
    if (unique.length === 0) return map;
    for (const card of await this.crews.findCardsByIds(unique)) {
      map.set(card.id, {
        crew_id: card.crewCode,
        name: card.name,
        tag: card.tag,
      });
    }
    return map;
  }

  /** Who a case is about: a Captain, or a crew (M21 round 2). */
  private subject(
    kase: MongoEntity<ReportCase>,
    players: Map<string, ReportPlayerRef>,
    crews: Map<string, ReportCrewRef>,
  ): Pick<ReportCaseRow, 'target' | 'reported' | 'crew'> {
    const id = String(kase.reportedId);
    if (isCrewCase(kase)) {
      return {
        target: ReportTarget.CREW,
        reported: this.unknownRef(),
        crew: crews.get(id) ?? { crew_id: null, name: null, tag: null },
      };
    }
    return {
      target: ReportTarget.PLAYER,
      reported: players.get(id) ?? this.unknownRef(),
      crew: null,
    };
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
