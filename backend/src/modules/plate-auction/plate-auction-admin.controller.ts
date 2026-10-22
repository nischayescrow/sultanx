import { Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { PlateAuctionIdParamDto } from './dto/plate-auction.dto';
import { PlateAuctionService } from './plate-auction.service';

/**
 * Admin website (ADM-14): close early or cancel an auction. Escrow refunds
 * and the lease grant run here, through the ledger, so the admin never
 * writes RG itself (M26 decision 1). Admin and Live Ops; audited.
 */
@Controller('plate-auction/admin')
export class PlateAuctionAdminController {
  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  @AdminOnly(UserRole.LIVE_OPS)
  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  async close(@Param() params: PlateAuctionIdParamDto) {
    return { data: await this.plateAuctionService.adminClose(params.id) };
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@Param() params: PlateAuctionIdParamDto) {
    return { data: await this.plateAuctionService.adminCancel(params.id) };
  }
}
