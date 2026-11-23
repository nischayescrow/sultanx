import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import {
  CASE_NOT_OPEN,
  PlayerReportService,
} from '../player-report/player-report.service';
import { ReportReason } from '../player-report/schemas/player-report.schema';
import { RenameCardStack } from '../rename-card/rename-card-stack.service';
import { RenameCardSource } from '../rename-card/schemas/rename-card-credit.schema';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { UserService } from '../user/user.service';
import { SupportRepository } from './repositories/support.repository';

export const REASON_NOT_OFFENSIVE = 'REASON_NOT_OFFENSIVE';
export const TICKET_NOT_FOUND = 'TICKET_NOT_FOUND';

/**
 * M21 · Rename Cards on the staff side (Customer Support #9): support's only
 * grant is Rename Cards (no RC or RG), and a Captain whose name moderation
 * removes (an Offensive Username/Profile report) gets one free card to
 * choose a new name.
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
  ) {}

  /**
   * ADM-18b Remove Username (Offensive Username/Profile cases only): the
   * name is replaced by a server-generated one (Authentication #21 format),
   * the old name is kept as `removed` (blocked for everyone, never back in
   * My names, no card used), the Captain gets one free Rename Card, and the
   * case closes as Name removed.
   *
   * The card (`moderation:<caseId>`, unique ref) goes on the stack first, so
   * two staff at once can't remove twice; a failed rename takes it back.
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
    const user = await this.users.findLeanById(reportedId, { firstName: 1 });
    if (!user) throw new NotFoundException('Player not found');

    const ref = `moderation:${caseId}`;
    const credited = await this.stack.add({
      userId: reportedId,
      qty: 1,
      source: RenameCardSource.MODERATION,
      ref,
      staffId,
    });
    if (!credited) {
      throw new BadRequestException({
        code: CASE_NOT_OPEN,
        message: 'This case is already closed.',
      });
    }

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
      await this.stack.undo(ref);
      throw error;
    }

    try {
      await this.reports.closeAsNameRemoved(caseId, staffId, note);
    } catch (error) {
      // The name is already gone and the card given; only the case status is
      // behind (e.g. another staff closed it in between).
      this.logger.warn(
        `remove-username ${caseId}: name removed, case not closed: ${String(error)}`,
      );
    }
    return {
      data: {
        case_id: caseId,
        username,
        rename_cards: await this.stack.count(reportedId),
      },
    };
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

  /** Rename Cards held by the ticket's Captain (ADM-21b "Rename Cards"). */
  async cardsOfTicket(ticketNo: string): Promise<number | null> {
    const ticket = await this.tickets.findByNo(ticketNo);
    if (!ticket) return null;
    return this.stack.count(String(ticket.userId));
  }
}
