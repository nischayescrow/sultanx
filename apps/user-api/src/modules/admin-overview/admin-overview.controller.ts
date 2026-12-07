import { Controller, Get } from '@nestjs/common';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { STAFF_ROLES, UserRole } from '@/modules/user/schemas/user.schema';
import { AdminOverviewService } from './admin-overview.service';
import { AdminLiveCountsService } from './admin-live-counts.service';

@Controller('admin/overview')
export class AdminOverviewController {
  constructor(
    private readonly overview: AdminOverviewService,
    private readonly live: AdminLiveCountsService,
  ) {}

  /**
   * ADM-02 Overview: live KPIs + decision queue counts. Every staff role lands
   * here except QA (ADM-47, M26d: test-account gifts only, no other rights).
   */
  @AdminRead(...STAFF_ROLES.filter((r) => r !== UserRole.QA))
  @Get()
  get() {
    return this.overview.overview();
  }

  /**
   * BF34a #1: live counts per mode (queue, matches, Custom Rooms) and global
   * totals, for ADM-03c (mode off impact) and ADM-08b (emergency maintenance
   * impact). Counts only, cached 15 s. Config readers: Live Ops, Design,
   * Viewer, Lead (+ Admin); not Marketing, Support or QA.
   */
  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.VIEWER, UserRole.LEAD)
  @Get('live')
  liveCounts() {
    return this.live.counts();
  }
}
