import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { auditPlayerDecision } from '../player-report/moderation-audit';
import { AuthService } from '../auth/auth.service';
import { CrewService } from '../crew/crew.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import {
  CREW_NAME_MODERATED_NT,
  USERNAME_MODERATED_NT,
} from '../notif/notif.catalog';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import { PlayerReportService } from '../player-report/player-report.service';
import {
  isCrewReason,
  ReportReason,
  type CaseReason,
} from '../player-report/schemas/player-report.schema';
import { CASE_REASON_LABELS } from '../player-report/types/player-report.types';
import { RenameCardStack } from '../rename-card/rename-card-stack.service';
import { RenameCardSource } from '../rename-card/schemas/rename-card-credit.schema';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserService } from '../user/user.service';
import { SupportRepository } from './repositories/support.repository';

export const REASON_NOT_OFFENSIVE = 'REASON_NOT_OFFENSIVE';
export const TICKET_NOT_FOUND = 'TICKET_NOT_FOUND';
export const PLAYER_NOT_FOUND = 'PLAYER_NOT_FOUND';

/**
 * M21 · Rename Cards on the staff side (Customer Support #9): support's only
 * grant is Rename Cards (no RC or RG). A Username removed by moderation (an
 * Offensive Username/Profile report) is replaced by a generated name, with no
 * free Rename Card (#9, Ashish 2026-11-24).
 */
@Injectable()
export class SupportRenameService {
  private readonly logger = new Logger(SupportRenameService.name);

  constructor(
    private readonly tickets: SupportRepository,
    private readonly stack: RenameCardStack,
    @Inject(forwardRef(() => PlayerReportService))
    private readonly reports: PlayerReportService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => AuthService))
    private readonly auth: AuthService,
    @Inject(forwardRef(() => CrewService))
    private readonly crews: CrewService,
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
    @Optional() private readonly audit?: AdminAuditService,
  ) {}

  /**
   * ADM-18b Remove Username (Offensive Username/Profile cases only): the
   * name is replaced by a server-generated one (Authentication #21 format),
   * the old name is kept as `removed` (blocked for everyone, never back in
   * My names, no card used), and the case closes as Name removed. No free
   * Rename Card (Customer Support #9). The Captain gets NT-037 (Inbox + push).
   *
   * The case closes first (only while open), so two staff at once can't
   * remove twice; a failed rename opens it again.
   */
  async removeUsernameFromCase(
    caseId: string,
    staffId: string,
    note: string | null,
  ): Promise<{
    data: { case_id: string; username: string; rename_cards: number };
  }> {
    const { reportedId, reason } = await this.reports.openCase(caseId);
    if (reason !== ReportReason.OFFENSIVE_PROFILE) {
      throw new BadRequestException({
        code: REASON_NOT_OFFENSIVE,
        message:
          'Remove Username is only for Offensive Username/Profile reports.',
      });
    }
    const user = await this.users.findLeanById(reportedId, {
      firstName: 1,
      playerId: 1,
    });
    if (!user) throw new NotFoundException('Player not found');

    // CASE_NOT_OPEN when another staff closed it a moment ago.
    await this.reports.closeAsNameRemoved(caseId, staffId, note);

    let username: string;
    try {
      const providers = await this.auth.getUserProviderTypes(reportedId);
      const linked = providers.find((t) => t !== AuthType.GUEST);
      username = await this.auth.generateUniqueUserName(
        linked ?? AuthType.GUEST,
        null,
      );
      await this.users.removeUsername(reportedId, user.firstName, username);
    } catch (error) {
      const reopened = await this.reports
        .reopenNameRemoved(caseId, staffId)
        .catch(() => false);
      if (!reopened) {
        this.logger.warn(
          `remove-username ${caseId}: rename failed, case not reopened`,
        );
      }
      throw error;
    }
    // Row 33: the decision is filed under the Captain (ADM-39 "Other decisions").
    await auditPlayerDecision(this.audit, user.playerId);

    await this.notifyModeration(
      reportedId,
      USERNAME_MODERATED_NT,
      InboxMessageType.USERNAME_MODERATED,
      caseId,
      reason,
      { new_name: username },
    );
    return {
      data: {
        case_id: caseId,
        username,
        rename_cards: await this.stack.count(reportedId),
      },
    };
  }

  /**
   * M21 round 2 · ADM-18b Remove Crew name on a crew case (Ashish 2026-11-23
   * #1 and follow-up; Crew System rule still to be written): the crew
   * becomes "Crew {crew ID}", the old name is blocked for everyone, and the
   * case closes as Name removed. Any crew reason (Offensive Crew name,
   * Impersonation, Spam / advertising). The Leader gets NT-038 (Inbox +
   * push); the Leader's next rename is free, as every crew rename is today.
   */
  async removeCrewNameFromCase(
    caseId: string,
    staffId: string,
    note: string | null,
  ): Promise<{ data: { case_id: string; crew_id: string; name: string } }> {
    const { crewId, reason } = await this.reports.openCrewCase(caseId);
    if (!isCrewReason(reason)) {
      throw new BadRequestException({
        code: REASON_NOT_OFFENSIVE,
        message:
          'Remove Crew name is only for crew reports (Offensive Crew name, Impersonation, Spam / advertising).',
      });
    }
    const removed = await this.crews.removeName(
      crewId,
      staffId,
      `moderation:${caseId}`,
      reason,
    );

    try {
      await this.reports.closeAsNameRemoved(caseId, staffId, note);
    } catch (error) {
      // Nothing changed here (another staff removed the name a moment ago and
      // closed the case): answer as that case is closed.
      if (!removed.changed) throw error;
      this.logger.warn(
        `remove-crew-name ${caseId}: name removed, case not closed: ${String(error)}`,
      );
    }
    if (removed.changed && removed.leaderId) {
      await this.notifyModeration(
        removed.leaderId,
        CREW_NAME_MODERATED_NT,
        InboxMessageType.CREW_NAME_MODERATED,
        caseId,
        reason,
        { crew_name: removed.name },
      );
    }
    return {
      data: { case_id: caseId, crew_id: removed.crewCode, name: removed.name },
    };
  }

  /**
   * NT-037 / NT-038 (Notifications Catalog / Copy): Inbox + push, "reason:
   * {category}" plus the new name (`new_name` / `crew_name`). Best effort:
   * the name is already changed, so a failed notice is logged, not returned.
   * One Inbox row per case (`moderation:<caseId>`).
   */
  private async notifyModeration(
    userId: string,
    nt: string,
    type: InboxMessageType,
    caseId: string,
    reason: CaseReason,
    names: Record<string, string>,
  ): Promise<void> {
    const ref = `moderation:${caseId}`;
    const vars = {
      category: CASE_REASON_LABELS[reason] ?? String(reason),
      ...names,
    };
    try {
      await this.notif.writeInbox({ userId, type, sourceRef: ref, vars });
      await this.notif.push({
        userId,
        nt,
        variant: 'A',
        triggerRef: ref,
        vars,
      });
    } catch (error) {
      this.logger.error(`${nt} ${caseId}: ${String(error)}`);
    }
  }

  /**
   * ADM-21b Grant Rename Card (Customer Support #9): one card to the ticket's
   * Captain per click. `idempotencyKey` (one per click) makes a retry one grant.
   */
  async grantFromTicket(
    ticketNo: string,
    staffId: string,
    idempotencyKey: string,
  ): Promise<{
    data: { ticket_no: string; granted: boolean; rename_cards: number };
  }> {
    const ticket = await this.tickets.findByNo(ticketNo);
    if (!ticket) {
      throw new NotFoundException({
        code: TICKET_NOT_FOUND,
        message: 'Ticket not found',
      });
    }
    const userId = String(ticket.userId);
    const granted = await this.stack.add({
      userId,
      qty: 1,
      source: RenameCardSource.SUPPORT,
      ref: `support:${ticketNo}:${idempotencyKey}`,
      staffId,
    });
    return {
      data: {
        ticket_no: ticketNo,
        granted,
        rename_cards: await this.stack.count(userId),
      },
    };
  }

  /**
   * BF34a #10 · ADM-17b Grant Rename Card by player (Customer Support #9):
   * one card per click, same stack and audit row as the ticket grant, with
   * the staff reason kept on the row. `idempotencyKey` makes a retry one
   * grant. `playerId` is the 10-digit Player ID.
   */
  async grantToPlayer(
    playerId: string,
    staffId: string,
    idempotencyKey: string,
    reason: string,
  ): Promise<{
    data: { player_id: string; granted: boolean; rename_cards: number };
  }> {
    const user = /^\d{10}$/.test(playerId)
      ? await this.users.findPlayerByPlayerId(playerId, { _id: 1 })
      : null;
    if (!user?._id) {
      throw new NotFoundException({
        code: PLAYER_NOT_FOUND,
        message: 'Player not found',
      });
    }
    const userId = String(user._id);
    const granted = await this.stack.add({
      userId,
      qty: 1,
      source: RenameCardSource.SUPPORT,
      ref: `support:player:${playerId}:${idempotencyKey}`,
      staffId,
      reason: reason.trim(),
    });
    return {
      data: {
        player_id: playerId,
        granted,
        rename_cards: await this.stack.count(userId),
      },
    };
  }

  /** Rename Cards held by the ticket's Captain (ADM-21b "Rename Cards"). */
  async cardsOfTicket(ticketNo: string): Promise<number | null> {
    const ticket = await this.tickets.findByNo(ticketNo);
    if (!ticket) return null;
    return this.stack.count(String(ticket.userId));
  }
}
