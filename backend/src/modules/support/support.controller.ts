import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AnyStaff, RequirePermission } from '@/common/access/access.decorators';
import { GameApiService } from '@/modules/game-api/game-api.service';

type Payload = Record<string, unknown>;

const ATTACHMENTS = ['screenshot', 'log'];

/**
 * M13 Customer Support (Admin canvas 8): ADM-20 Ban appeals, ADM-21 Support
 * tickets and ADM-17b Moderation live in DriftGame (`/support/admin`), so
 * every route forwards with the staff member's own token. DriftGame allows
 * Support and Admin and writes the audit row.
 */
@RequirePermission('players')
@Controller('admin/support')
export class SupportController {
  constructor(private readonly game: GameApiService) {}

  /** ADM-21a queue + KPIs: `status`, `category`, `page`, `limit`. */
  @Get('tickets')
  tickets(@Req() req: Request, @Query() query: Payload) {
    return this.game.get(
      `/support/admin/tickets${queryOf(query, ['status', 'category', 'page', 'limit'])}`,
      req.headers.authorization,
    );
  }

  /** ADM-21b ticket. */
  @Get('tickets/:ticketNo')
  ticket(@Req() req: Request, @Param('ticketNo') ticketNo: string) {
    return this.game.get(
      `/support/admin/tickets/${encodeURIComponent(ticketNo)}`,
      req.headers.authorization,
    );
  }

  /** ADM-21b [SCREENSHOT] and the client log. */
  @Get('tickets/:ticketNo/attachments/:kind')
  async attachment(
    @Req() req: Request,
    @Param('ticketNo') ticketNo: string,
    @Param('kind') kind: string,
    @Res() res: Response,
  ): Promise<void> {
    if (!ATTACHMENTS.includes(kind))
      throw new BadRequestException('kind must be screenshot or log');
    const file = await this.game.file(
      `/support/admin/tickets/${encodeURIComponent(ticketNo)}/attachments/${kind}`,
      req.headers.authorization,
    );
    res
      .set({
        'Content-Type': file.mime,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(file.data);
  }

  /** ADM-21b Send reply `{ text, status: in_review | resolved }`. */
  @Post('tickets/:ticketNo/reply')
  @HttpCode(HttpStatus.OK)
  reply(
    @Req() req: Request,
    @Param('ticketNo') ticketNo: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/tickets/${encodeURIComponent(ticketNo)}/reply`,
      req.headers.authorization,
      { text: body?.text, status: body?.status },
    );
  }

  /** M21 ADM-21b "Rename Cards": the cards the ticket's Captain holds. */
  @Get('tickets/:ticketNo/rename-cards')
  renameCards(@Req() req: Request, @Param('ticketNo') ticketNo: string) {
    return this.game.get(
      `/support/admin/tickets/${encodeURIComponent(ticketNo)}/rename-cards`,
      req.headers.authorization,
    );
  }

  /**
   * M21 ADM-21b Grant Rename Card `{ idempotencyKey }`: one card per click,
   * a retry with the same key grants nothing more (Customer Support #9:
   * support's only grant).
   */
  @Post('tickets/:ticketNo/rename-card')
  @HttpCode(HttpStatus.OK)
  grantRenameCard(
    @Req() req: Request,
    @Param('ticketNo') ticketNo: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/tickets/${encodeURIComponent(ticketNo)}/rename-card`,
      req.headers.authorization,
      { idempotencyKey: body?.idempotencyKey },
    );
  }

  /** ADM-20 appeal queue: `status`, `page`, `limit`. */
  @Get('appeals')
  appeals(@Req() req: Request, @Query() query: Payload) {
    return this.game.get(
      `/support/admin/appeals${queryOf(query, ['status', 'page', 'limit'])}`,
      req.headers.authorization,
    );
  }

  /** ADM-20 appeal: suspension, linked case, appeal text. */
  @Get('appeals/:ticketNo')
  appeal(@Req() req: Request, @Param('ticketNo') ticketNo: string) {
    return this.game.get(
      `/support/admin/appeals/${encodeURIComponent(ticketNo)}`,
      req.headers.authorization,
    );
  }

  /** ADM-20 Uphold / Reverse `{ decision, text }`. */
  @Post('appeals/:ticketNo/decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @Req() req: Request,
    @Param('ticketNo') ticketNo: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/appeals/${encodeURIComponent(ticketNo)}/decision`,
      req.headers.authorization,
      { decision: body?.decision, text: body?.text },
    );
  }

  /** ADM-17b Moderation: a player's suspensions, by Player ID. */
  @Get('players/:playerId/suspensions')
  suspensions(@Req() req: Request, @Param('playerId') playerId: string) {
    return this.game.get(
      `/support/admin/players/${encodeURIComponent(playerId)}/suspensions`,
      req.headers.authorization,
    );
  }

  /**
   * BF34a #10 · ADM-17a result rows `?ids=` (1–50 comma-separated Player
   * IDs): sign-in, created, last seen, app version, status. Support + Admin.
   */
  @Get('players/summary')
  playerSummary(@Req() req: Request, @Query() query: Payload) {
    return this.game.get(
      `/support/admin/players/summary${queryOf(query, ['ids'])}`,
      req.headers.authorization,
    );
  }

  /**
   * BF34a #10 + NEW-9 · ADM-17b Player record plus one ledger page
   * (`asset`, `cursor`, `limit`). Support + Admin, read only.
   */
  @Get('players/:playerId/record')
  playerRecord(
    @Req() req: Request,
    @Param('playerId') playerId: string,
    @Query() query: Payload,
  ) {
    return this.game.get(
      `/support/admin/players/${encodeURIComponent(playerId)}/record${queryOf(query, ['asset', 'cursor', 'limit'])}`,
      req.headers.authorization,
    );
  }

  /**
   * Maulik §106 (Ashish §66) Support's "Captain's history": this Captain's
   * moderation audit rows only (`limit`, `before`). The game picks the rows;
   * the full audit log (ADM-39, `audit` area) stays closed to Support.
   */
  @Get('players/:playerId/history')
  playerHistory(
    @Req() req: Request,
    @Param('playerId') playerId: string,
    @Query() query: Payload,
  ) {
    return this.game.get(
      `/support/admin/players/${encodeURIComponent(playerId)}/history${queryOf(query, ['limit', 'before'])}`,
      req.headers.authorization,
    );
  }

  /**
   * BF34a #10 · ADM-17b Grant Rename Card by player `{ idempotencyKey,
   * reason }` (Customer Support #9: support's only grant). One card per
   * click; a retry with the same key grants nothing more.
   */
  @Post('players/:playerId/rename-card')
  @HttpCode(HttpStatus.OK)
  grantPlayerRenameCard(
    @Req() req: Request,
    @Param('playerId') playerId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/players/${encodeURIComponent(playerId)}/rename-card`,
      req.headers.authorization,
      { idempotencyKey: body?.idempotencyKey, reason: body?.reason },
    );
  }

  /**
   * BF34a NEW-11 · ADM-17b Unblock `{ reason }`: lifts a ban (a suspension
   * with no end date) or a legacy block. A timed suspension is refused
   * (409 SUSPENSION_TIMED), so is an account that is not blocked
   * (409 NOT_BLOCKED). DriftGame allows Admin and Lead only and writes its
   * own audit row. LEAD has no `players` area here, so this route checks
   * only for a staff session and the game decides the role.
   */
  @AnyStaff()
  @Post('players/:playerId/unblock')
  @HttpCode(HttpStatus.OK)
  unblock(
    @Req() req: Request,
    @Param('playerId') playerId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/players/${encodeURIComponent(playerId)}/unblock`,
      req.headers.authorization,
      { reason: body?.reason },
    );
  }
}

function queryOf(query: Payload | undefined, keys: string[]): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const key of keys) {
    const v = query[key];
    if (typeof v === 'string' || typeof v === 'number')
      if (v !== '') params.append(key, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}
