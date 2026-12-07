import {
  BadRequestException,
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
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateCrownBatchDto,
  ListPlateAuctionsQueryDto,
  TwoDigitWeekQueryDto,
} from './dto/plate-auction.dto';
import { PlateAuctionService } from './plate-auction.service';
import { RequirePermission } from '@/common/access/access.decorators';

/** ADM-14 Plate auctions (M20): list, the 2-digit week count, schedule a batch, close early, cancel. */
@RequirePermission('store')
@Controller('admin/plate-auction')
export class PlateAuctionController {
  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Req() req: Request, @Query() query: ListPlateAuctionsQueryDto) {
    return this.plateAuctionService.findAll(query, req.headers.authorization);
  }

  @Get('rules')
  @HttpCode(HttpStatus.OK)
  rules(@Req() req: Request) {
    return this.plateAuctionService.rules(req.headers.authorization);
  }

  @Get('two-digit-week')
  @HttpCode(HttpStatus.OK)
  twoDigitWeek(@Req() req: Request, @Query() query: TwoDigitWeekQueryDto) {
    return this.plateAuctionService.twoDigitWeek(
      query,
      req.headers.authorization,
    );
  }

  @Post('batch')
  @HttpCode(HttpStatus.CREATED)
  batch(@Req() req: Request, @Body() dto: CreateCrownBatchDto) {
    return this.plateAuctionService.createBatch(dto, req.headers.authorization);
  }

  @Post('close/:id')
  @HttpCode(HttpStatus.OK)
  close(@Req() req: Request, @Param('id') id: string) {
    return this.plateAuctionService.close(idOf(id), req.headers.authorization);
  }

  @Post('cancel/:id')
  @HttpCode(HttpStatus.OK)
  cancel(@Req() req: Request, @Param('id') id: string) {
    return this.plateAuctionService.cancel(idOf(id), req.headers.authorization);
  }
}

function idOf(id: string): string {
  const v = id.trim();
  if (!isObjectIdOrHexString(v))
    throw new BadRequestException('Invalid auction id!');
  return v;
}
