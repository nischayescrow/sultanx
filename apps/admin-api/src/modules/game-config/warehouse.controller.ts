import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { GameApiService } from '@/modules/game-api/game-api.service';

/**
 * BF34b #3 / #15 warehouse reads (display only): ADM-05 convergence, ADM-06a
 * Car Basket Index, A/B results. The game answers `rows: null` with
 * `source: 'none'` until the BigQuery reader (A26) is connected. Game roles:
 * LIVE_OPS, DESIGN, LEAD.
 */
@RequirePermission('liveops', 'read')
@Controller('admin/warehouse')
export class WarehouseController {
  constructor(private readonly game: GameApiService) {}

  @Get('status')
  status(@Req() req: Request) {
    return this.read(req, '/warehouse/admin/status');
  }

  @Get('convergence')
  convergence(@Req() req: Request, @Query('weeks') weeks?: string) {
    return this.read(req, `/warehouse/admin/convergence${weeksQs(weeks)}`);
  }

  @Get('car-basket')
  carBasket(@Req() req: Request, @Query('weeks') weeks?: string) {
    return this.read(req, `/warehouse/admin/car-basket${weeksQs(weeks)}`);
  }

  @Get('ab/:expId')
  ab(@Req() req: Request, @Param('expId') expId: string) {
    return this.read(req, `/warehouse/admin/ab/${encodeURIComponent(expId)}`);
  }

  private read(req: Request, path: string) {
    return this.game.get(path, req.headers.authorization);
  }
}

const weeksQs = (weeks?: string) =>
  weeks ? `?weeks=${encodeURIComponent(weeks)}` : '';
