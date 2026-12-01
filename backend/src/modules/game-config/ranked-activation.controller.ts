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

/**
 * BF34b NEW-2 · ADM-04 Ranked activation, on the game's
 * `ranked-activation/admin` routes with the caller's token. Read: LIVE_OPS,
 * DESIGN, LEAD. Activate: LEAD (Bilkesh) and ADMIN; the game checks the role,
 * the data bar and the reason (the approval record) and writes the audit row.
 */
@RequirePermission('liveops', 'read')
@Controller('admin/ranked-activation')
export class RankedActivationController {
  constructor(private readonly game: GameApiService) {}

  @Get()
  overview(@Req() req: Request) {
    return this.game.get('/ranked-activation/admin', req.headers.authorization);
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
