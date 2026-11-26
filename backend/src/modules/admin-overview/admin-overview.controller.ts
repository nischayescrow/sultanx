import { Controller, Get } from '@nestjs/common';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { STAFF_ROLES } from '@/modules/user/schemas/user.schema';
import { AdminOverviewService } from './admin-overview.service';

@Controller('admin/overview')
export class AdminOverviewController {
  constructor(private readonly overview: AdminOverviewService) {}

  /** ADM-02 Overview: live KPIs + decision queue counts. Every staff role lands here. */
  @AdminRead(...STAFF_ROLES)
  @Get()
  get() {
    return this.overview.overview();
  }
}
