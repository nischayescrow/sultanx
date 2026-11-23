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
import type { FastifyRequest } from 'fastify';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  CreateCrownBatchDto,
  PlateAuctionIdParamDto,
  TwoDigitWeekQueryDto,
} from './dto/plate-auction.dto';
import { PlateAuctionService } from './plate-auction.service';
import { PlateAuctionStatus } from './types/plate-auction.type';

/**
 * Admin website (ADM-14): release a Crown batch, list, close early or
 * cancel. Escrow refunds and the Crown grant run here, through the ledger,
 * so the admin never writes RG itself (M26 decision 1). Admin and Live Ops.
 */
@Controller('plate-auction/admin')
export class PlateAuctionAdminController {
  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  @AdminOnly(UserRole.LIVE_OPS)
  @Get()
  @HttpCode(HttpStatus.OK)
  list(@Query('status') status?: string, @Query('limit') limit?: string) {
    const s = Object.values(PlateAuctionStatus).includes(
      status as PlateAuctionStatus,
    )
      ? (status as PlateAuctionStatus)
      : null;
    return this.plateAuctionService.adminList(s, Number(limit) || 100);
  }

  /** ADM-14 Batch summary: "2-digit this week · UAE  N / 20" (#31). */
  @AdminOnly(UserRole.LIVE_OPS)
  @Get('two-digit-week')
  @HttpCode(HttpStatus.OK)
  twoDigitWeek(@Query() q: TwoDigitWeekQueryDto) {
    return this.plateAuctionService.adminTwoDigitWeek(q.country, q.at);
  }

  /** #12, #31: a Crown release batch (2-digit rules applied per plate). */
  @AdminOnly(UserRole.LIVE_OPS)
  @Post('batch')
  @HttpCode(HttpStatus.CREATED)
  batch(@Req() req: FastifyRequest, @Body() dto: CreateCrownBatchDto) {
    return this.plateAuctionService.createBatch(dto, req.user ?? null);
  }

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
