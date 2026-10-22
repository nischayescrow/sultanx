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
import { RankConfigService } from './rank-config.service';
import { RequirePermission } from '@/common/access/access.decorators';

// Read-only (MF1): the rank ladder ships by DriftGame migration; rules are the `rank` key (Rank Rules).
@RequirePermission('design')
@Controller('admin/rank-config')
export class RankConfigController {
  constructor(private readonly rankConfigService: RankConfigService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid rank config id!');
    }
    return this.rankConfigService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.rankConfigService.findAll(limit, page);
    }
    return this.rankConfigService.search(text, limit, page);
  }

  @Get('active')
  @HttpCode(HttpStatus.OK)
  getActive() {
    return this.rankConfigService.getActive();
  }

  @Get('delete-check/:id')
  @HttpCode(HttpStatus.OK)
  getDeleteStatus(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid rank config id!');
    }
    return this.rankConfigService.getDeleteStatus(id.trim());
  }
}
