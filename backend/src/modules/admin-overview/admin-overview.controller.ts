import { Controller, Get } from '@nestjs/common';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { STAFF_ROLES, UserRole } from '@/modules/user/schemas/user.schema';
import { AdminOverviewService } from './admin-overview.service';

@Controller('admin/overview')
export class AdminOverviewController {
  constructor(private readonly overview: AdminOverviewService) {}

  /**
   * ADM-02 Overview: live KPIs + decision queue counts. Every staff role lands
   * here except QA (ADM-47, M26d: test-account gifts only, no other rights).
   */
  @AdminRead(...STAFF_ROLES.filter((r) => r !== UserRole.QA))
  @Get()
  get() {
    return this.overview.overview();
  }
}
