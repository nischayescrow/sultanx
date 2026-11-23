import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { GameApiService } from '@/modules/game-api/game-api.service';

type Payload = Record<string, unknown>;

/**
 * ADM-18 Reports (M10): the moderation queue lives in DriftGame
 * (`/reports/admin`), so every route forwards with the staff member's own
 * token. DriftGame allows Support and Admin and writes the audit row.
 * Decisions: Dismiss, Suspend (M13) and Remove Username (M21), the last two
 * on DriftGame's `/support/admin` routes.
 */
@RequirePermission('players')
@Controller('admin/reports')
export class PlayerReportController {
  constructor(private readonly game: GameApiService) {}

  /** ADM-18a queue: `status`, `reason`, `page`, `limit`. */
  @Get()
  list(@Req() req: Request, @Query() query: Payload) {
    return this.game.get(
      `/reports/admin${queryOf(query)}`,
      req.headers.authorization,
    );
  }

  /** ADM-18b case. */
  @Get(':caseId')
  find(@Req() req: Request, @Param('caseId') caseId: string) {
    return this.game.get(
      `/reports/admin/${encodeURIComponent(caseId)}`,
      req.headers.authorization,
    );
  }

  /** ADM-18b Dismiss (no action on the account). */
  @Post(':caseId/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(
    @Req() req: Request,
    @Param('caseId') caseId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/reports/admin/${encodeURIComponent(caseId)}/dismiss`,
      req.headers.authorization,
      typeof body?.note === 'string' ? { note: body.note } : {},
    );
  }

  /**
   * ADM-18b Suspend (M13): closes the case as suspended and blocks the
   * account. `permanent`, or `duration_days` 1–3650 (the GDD names no
   * lengths); the game validates.
   */
  @Post(':caseId/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Req() req: Request,
    @Param('caseId') caseId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/report-cases/${encodeURIComponent(caseId)}/suspend`,
      req.headers.authorization,
      {
        permanent: body?.permanent,
        ...(body?.duration_days !== undefined
          ? { duration_days: body.duration_days }
          : {}),
        ...(typeof body?.note === 'string' ? { note: body.note } : {}),
      },
    );
  }

  /**
   * M21 round 2 · ADM-18b Remove Crew name (crew case; the crew
   * reasons only: Offensive Crew name, Impersonation, Spam / advertising): the game renames the crew "Crew {crew ID}", blocks
   * the old name for everyone and closes the case as `name_removed`.
   */
  @Post(':caseId/remove-crew-name')
  @HttpCode(HttpStatus.OK)
  removeCrewName(
    @Req() req: Request,
    @Param('caseId') caseId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/report-cases/${encodeURIComponent(caseId)}/remove-crew-name`,
      req.headers.authorization,
      typeof body?.note === 'string' ? { note: body.note } : {},
    );
  }

  /**
   * M21 ADM-18b Remove Username (Offensive Username/Profile cases only): the
   * game gives the Captain a generated name and one free Rename Card, and
   * closes the case as `name_removed` (Customer Support #9).
   */
  @Post(':caseId/remove-username')
  @HttpCode(HttpStatus.OK)
  removeUsername(
    @Req() req: Request,
    @Param('caseId') caseId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(
      `/support/admin/report-cases/${encodeURIComponent(caseId)}/remove-username`,
      req.headers.authorization,
      typeof body?.note === 'string' ? { note: body.note } : {},
    );
  }
}

function queryOf(query: Payload | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const key of ['status', 'reason', 'page', 'limit']) {
    const v = query[key];
    if (typeof v === 'string' || typeof v === 'number')
      if (v !== '') params.append(key, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}
