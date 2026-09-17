import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
} from '@nestjs/common';
import { ScoreConfigService } from './score-config.service';

@Controller('score-config')
export class ScoreConfigController {
  constructor(private readonly scoreConfigService: ScoreConfigService) {}

  /** Paginated score config catalog. */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: number, @Query('page') page?: number) {
    return this.scoreConfigService.findAll(
      limit ? Number(limit) : 20,
      page ? Number(page) : 0,
    );
  }

  /** Fetch one score config by Mongo id. */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.scoreConfigService.findById(id.trim());
  }
}
