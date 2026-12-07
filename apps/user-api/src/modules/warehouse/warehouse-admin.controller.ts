import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
} from '@nestjs/common';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { WarehouseAdminService, weeksParam } from './warehouse-admin.service';

const READ = [UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD];
const EXPERIMENT_ID = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * BF34b #3 / #15: warehouse reads for the admin (ADM-05, ADM-06a, A/B
 * results). Same readers as the config pages; reads are not audited.
 */
@Controller('warehouse/admin')
export class WarehouseAdminController {
  constructor(private readonly svc: WarehouseAdminService) {}

  @AdminRead(...READ)
  @Get('status')
  status() {
    return { data: this.svc.status() };
  }

  @AdminRead(...READ)
  @Get('convergence')
  async convergence(@Query('weeks') weeks?: string) {
    return { data: await this.svc.convergence(weeksParam(weeks)) };
  }

  @AdminRead(...READ)
  @Get('car-basket')
  async carBasket(@Query('weeks') weeks?: string) {
    return { data: await this.svc.carBasket(weeksParam(weeks)) };
  }

  @AdminRead(...READ)
  @Get('ab/:expId')
  async abResults(@Param('expId') expId: string) {
    if (!EXPERIMENT_ID.test(expId)) {
      throw new BadRequestException({ code: 'WAREHOUSE_BAD_EXPERIMENT' });
    }
    return { data: await this.svc.abResults(expId) };
  }
}
