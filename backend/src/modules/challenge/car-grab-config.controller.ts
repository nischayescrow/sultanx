import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { CarGrabConfigService } from './car-grab-config.service';
import { RequirePermission } from '@/common/access/access.decorators';

// Read-only (MF1): Car Grab is DriftGame's `club_car_grab` key (Lobby Config).
@RequirePermission('liveops')
@Controller('admin/car-grab-config')
export class CarGrabConfigController {
  constructor(private readonly carGrabConfigService: CarGrabConfigService) {}

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.carGrabConfigService.findAll(limit, page);
    }
    return this.carGrabConfigService.search(text, limit, page);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid car grab config id!');
    }
    return this.carGrabConfigService.findById(id.trim());
  }
}
