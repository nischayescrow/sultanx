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

/**
 * BF34b NEW-6 · ADM-45 "Propose a design change". Propose: LIVE_OPS, DESIGN,
 * LEAD (the roles that read the config pages); list: the same roles (Maulik
 * §108 #6). The game checks
 * the role, validates the body, audits it and emails Ashish. Nothing in the
 * config or the GDD changes.
 * Status (Ashish 2026-12-01 row 12): Submitted → In review → Accepted /
 * Rejected (reason) / Parked; the game lets only Ashish (DESIGN) move it and
 * writes the audit row.
 */
@RequirePermission('design', 'read')
@Controller('admin/design-change')
export class DesignChangeController {
  constructor(private readonly game: GameApiService) {}

  @Post()
  propose(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.game.post(
      '/design-change/admin',
      req.headers.authorization,
      body ?? {},
    );
  }

  @RequirePermission('design')
  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  setStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.game.post(
      `/design-change/admin/${encodeURIComponent(id)}/status`,
      req.headers.authorization,
      body ?? {},
    );
  }

  @Get()
  list(
    @Req() req: Request,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const q = new URLSearchParams();
    if (page) q.set('page', page);
    if (limit) q.set('limit', limit);
    const qs = q.toString();
    return this.game.get(
      `/design-change/admin${qs ? `?${qs}` : ''}`,
      req.headers.authorization,
    );
  }
}
