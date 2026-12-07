import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { GameApiService } from '@/modules/game-api/game-api.service';
import { GameConfigService } from './game-config.service';

type Approval = {
  approved_by?: string | null;
  approved_by_name?: string | null;
};

/**
 * BF34b NEW-2 · ADM-04 Ranked activation, on the game's
 * `ranked-activation/admin` routes with the caller's token. Read: LIVE_OPS,
 * DESIGN, LEAD. Activate: LEAD (Bilkesh) and ADMIN; the game checks the role,
 * the data bar and the reason (the approval record) and writes the audit row.
 */
@RequirePermission('liveops', 'read')
@Controller('admin/ranked-activation')
export class RankedActivationController {
  constructor(
    private readonly game: GameApiService,
    private readonly gameConfig: GameConfigService,
  ) {}

  /** The approval record gets the approver's name (ADM-04 board). */
  @Get()
  async overview(@Req() req: Request) {
    const res = await this.game.get<{
      data?: { modes?: { last_approval?: Approval | null }[] };
    }>('/ranked-activation/admin', req.headers.authorization);
    const approvals = (res.data?.modes ?? [])
      .map((m) => m.last_approval)
      .filter((a): a is Approval => !!a);
    const names = await this.gameConfig.staffNames(
      approvals.map((a) => a.approved_by),
    );
    for (const a of approvals) {
      a.approved_by_name = a.approved_by
        ? (names.get(a.approved_by) ?? 'Unknown')
        : null;
    }
    return res;
  }

  @Post(':mode/activate')
  @HttpCode(HttpStatus.OK)
  activate(
    @Req() req: Request,
    @Param('mode') mode: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.game.post(
      `/ranked-activation/admin/${encodeURIComponent(mode)}/activate`,
      req.headers.authorization,
      body ?? {},
    );
  }
}
