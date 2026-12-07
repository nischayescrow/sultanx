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
import { ScoreConfigService } from './score-config.service';
import { RequirePermission } from '@/common/access/access.decorators';

// Read-only (MF1): scoring is DriftGame's locked `scoring` key.
@RequirePermission('design')
@Controller('admin/score-config')
export class ScoreConfigController {
  constructor(private readonly scoreConfigService: ScoreConfigService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid score config id!');
    }
    return this.scoreConfigService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.scoreConfigService.findAll(limit, page);
    }
    return this.scoreConfigService.search(text, limit, page);
  }

  @Get('active/:gameModeId')
  @HttpCode(HttpStatus.OK)
  getActive(@Param('gameModeId') gameModeId: string) {
    if (!isObjectIdOrHexString(gameModeId)) {
      throw new BadRequestException('Invalid game mode id!');
    }
    return this.scoreConfigService.getActive(gameModeId.trim());
  }

  @Get('delete-check/:id')
  @HttpCode(HttpStatus.OK)
  getDeleteStatus(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid score config id!');
    }
    return this.scoreConfigService.getDeleteStatus(id.trim());
  }
}
