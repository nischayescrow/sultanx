import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { RequirePermission } from '@/common/access/access.decorators';
import { AntiCheatService } from './anti-cheat.service';

/** Anti-cheat review queue, read-only until DriftGame adds release / void. */
@RequirePermission('players', 'read')
@Controller('admin/anti-cheat')
export class AntiCheatController {
  constructor(private readonly antiCheatService: AntiCheatService) {}

  @Get('flags')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('status') status?: string,
    @Query('level') level?: string,
    @Query('userId') userId?: string,
    @Query('matchId') matchId?: string,
    @Query('limit') limit?: number,
    @Query('page') page?: number,
  ) {
    return this.antiCheatService.search(
      { status, level, userId, matchId },
      limit,
      page,
    );
  }

  @Get('open-counts')
  @HttpCode(HttpStatus.OK)
  openCounts() {
    return this.antiCheatService.openCounts();
  }
}
