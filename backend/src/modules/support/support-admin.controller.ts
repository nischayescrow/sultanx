import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '../user/schemas/user.schema';
import { SupportService } from './support.service';
import { SuspensionService } from './suspension.service';
import { SupportRenameService } from './support-rename.service';
import { TicketPurchaseService } from './ticket-purchase.service';
import {
  AdminReplyDto,
  AdminTicketQueryDto,
  AppealDecisionDto,
  BanPlayerDto,
  GrantPlayerRenameCardDto,
  GrantRenameCardDto,
  RemoveUsernameDto,
  SuspendCaseDto,
  UnblockPlayerDto,
} from './dto/support.dto';
import { AttachmentKind } from './types/support.types';

/**
 * M13 admin (Admin canvas 8): ADM-18b Suspend, ADM-17b Moderation, ADM-20
 * Ban appeals, ADM-21 Support tickets. Support + Admin.
 */
@Controller('support/admin')
export class SupportAdminController {
  constructor(
    private readonly support: SupportService,
    private readonly suspensions: SuspensionService,
    private readonly renames: SupportRenameService,
    private readonly purchases: TicketPurchaseService,
  ) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** ADM-21a ticket queue + KPIs. */
  @AdminRead(UserRole.SUPPORT)
  @Get('tickets')
  tickets(@Query() q: AdminTicketQueryDto) {
    return this.support.adminList(q);
  }

  /**
   * ADM-21b ticket. BF34a #13: plus `purchase`, the order state of the
   * ticket's order and the store support link (Purchase panel).
   */
  @AdminRead(UserRole.SUPPORT)
  @Get('tickets/:ticketNo')
  async ticket(@Param('ticketNo') ticketNo: string) {
    const res = await this.support.adminGet(ticketNo);
    return {
      ...res,
      data: { ...res.data, purchase: await this.purchases.ofTicket(ticketNo) },
    };
  }

  /** ADM-21b [SCREENSHOT] / client log. */
  @AdminRead(UserRole.SUPPORT)
  @Get('tickets/:ticketNo/attachments/:kind')
  async attachment(
    @Param('ticketNo') ticketNo: string,
    @Param('kind', new ParseEnumPipe(AttachmentKind)) kind: AttachmentKind,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.support.adminAttachment(ticketNo, kind);
    await reply
      .header('Content-Type', file.mime)
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(file.data);
  }

  /** ADM-21b Send reply (thread, state, Inbox, NT-029). */
  @AdminOnly(UserRole.SUPPORT)
  @Post('tickets/:ticketNo/reply')
  @HttpCode(HttpStatus.OK)
  reply(
    @Req() req: FastifyRequest,
    @Param('ticketNo') ticketNo: string,
    @Body() body: AdminReplyDto,
  ) {
    return this.support.reply(ticketNo, this.uid(req), body);
  }

  /** ADM-20 appeal queue. */
  @AdminRead(UserRole.SUPPORT)
  @Get('appeals')
  appeals(@Query() q: AdminTicketQueryDto) {
    return this.support.adminAppeals(q);
  }

  /** ADM-20 appeal detail. */
  @AdminRead(UserRole.SUPPORT)
  @Get('appeals/:ticketNo')
  appealDetail(@Param('ticketNo') ticketNo: string) {
    return this.support.adminAppeal(ticketNo);
  }

  /** ADM-20 Uphold / Reverse. */
  @AdminOnly(UserRole.SUPPORT)
  @Post('appeals/:ticketNo/decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @Req() req: FastifyRequest,
    @Param('ticketNo') ticketNo: string,
    @Body() body: AppealDecisionDto,
  ) {
    return this.support.decideAppeal(ticketNo, this.uid(req), body);
  }

  /** M21 ADM-21b: the ticket Captain's Rename Cards (the "Rename Cards" row). */
  @AdminRead(UserRole.SUPPORT)
  @Get('tickets/:ticketNo/rename-cards')
  async ticketRenameCards(@Param('ticketNo') ticketNo: string) {
    return {
      data: {
        ticket_no: ticketNo,
        rename_cards: await this.renames.cardsOfTicket(ticketNo),
      },
    };
  }

  /** M21 ADM-21b Grant Rename Card (Customer Support #9: support's only grant). */
  @AdminOnly(UserRole.SUPPORT)
  @Post('tickets/:ticketNo/rename-card')
  @HttpCode(HttpStatus.OK)
  grantRenameCard(
    @Req() req: FastifyRequest,
    @Param('ticketNo') ticketNo: string,
    @Body() body: GrantRenameCardDto,
  ) {
    return this.renames.grantFromTicket(
      ticketNo,
      this.uid(req),
      body.idempotencyKey,
    );
  }

  /**
   * M21 ADM-18b Remove Username (Offensive Username/Profile): generated name,
   * no free Rename Card (Customer Support #9), case closed as Name removed.
   */
  @AdminOnly(UserRole.SUPPORT)
  @Post('report-cases/:caseId/remove-username')
  @HttpCode(HttpStatus.OK)
  removeUsername(
    @Req() req: FastifyRequest,
    @Param('caseId') caseId: string,
    @Body() body: RemoveUsernameDto,
  ) {
    return this.renames.removeUsernameFromCase(
      caseId,
      this.uid(req),
      body.note?.trim() || null,
    );
  }

  /**
   * M21 round 2 · ADM-18b Remove Crew name (crew case, Offensive
   * Username/Profile): "Crew {crew ID}", old name blocked, case closed as
   * Name removed.
   */
  @AdminOnly(UserRole.SUPPORT)
  @Post('report-cases/:caseId/remove-crew-name')
  @HttpCode(HttpStatus.OK)
  removeCrewName(
    @Req() req: FastifyRequest,
    @Param('caseId') caseId: string,
    @Body() body: RemoveUsernameDto,
  ) {
    return this.renames.removeCrewNameFromCase(
      caseId,
      this.uid(req),
      body.note?.trim() || null,
    );
  }

  /** ADM-18b Suspend: closes the report case and suspends the account. */
  @AdminOnly(UserRole.SUPPORT)
  @Post('report-cases/:caseId/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Req() req: FastifyRequest,
    @Param('caseId') caseId: string,
    @Body() body: SuspendCaseDto,
  ) {
    return this.suspensions.suspendFromCase(caseId, this.uid(req), body);
  }

  /**
   * Users → Block (Customer Support rule 17): a ban is a suspension case with
   * no end date and a reason category; the Captain gets APP-12.
   */
  @AdminOnly(UserRole.SUPPORT)
  @Post('players/:playerId/ban')
  @HttpCode(HttpStatus.OK)
  ban(
    @Req() req: FastifyRequest,
    @Param('playerId') playerId: string,
    @Body() body: BanPlayerDto,
  ) {
    return this.suspensions.banPlayer(playerId, this.uid(req), body);
  }

  /**
   * BF34a NEW-11 · ADM-17b Unblock (Nischay 2026-11-30 #2): lifts a ban (a
   * suspension with no end date, or a legacy block). ADMIN and LEAD; the
   * required reason goes to the audit row (ADM-39).
   */
  @AdminOnly(UserRole.LEAD)
  @Post('players/:playerId/unblock')
  @HttpCode(HttpStatus.OK)
  unblock(@Param('playerId') playerId: string, @Body() body: UnblockPlayerDto) {
    void body; // validated; the reason is read by the audit interceptor
    return this.suspensions.unblockPlayer(playerId);
  }

  /**
   * BF34a #10 · ADM-17b Grant Rename Card by player (Customer Support #9:
   * support's only grant). Reason required; audit row via `@AdminOnly`.
   */
  @AdminOnly(UserRole.SUPPORT)
  @Post('players/:playerId/rename-card')
  @HttpCode(HttpStatus.OK)
  grantPlayerRenameCard(
    @Req() req: FastifyRequest,
    @Param('playerId') playerId: string,
    @Body() body: GrantPlayerRenameCardDto,
  ) {
    return this.renames.grantToPlayer(
      playerId,
      this.uid(req),
      body.idempotencyKey,
      body.reason,
    );
  }

  /** ADM-17b Moderation: a Captain's suspensions. */
  @AdminRead(UserRole.SUPPORT)
  @Get('players/:playerId/suspensions')
  playerSuspensions(@Param('playerId') playerId: string) {
    return this.suspensions.historyOfPlayer(playerId);
  }
}
