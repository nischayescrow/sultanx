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
import { SeasonService } from './season.service';
import { RequirePermission } from '@/common/access/access.decorators';

// Read-only (MF1): seasons are DriftGame's `season_calendar` key (Season Calendar).
@RequirePermission('progression')
@Controller('admin/season')
export class SeasonController {
  constructor(private readonly seasonService: SeasonService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid season id!');
    }
    return this.seasonService.findById(id.trim());
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit: number, @Query('page') page: number) {
    return this.seasonService.findAll(limit, page);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text?.trim()) {
      return this.seasonService.findAll(limit, page);
    }
    return this.seasonService.search(text, limit, page);
  }
}
