import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateScoreConfigDto,
  UpdateScoreConfigDto,
} from './dto/score-config.dto';
import { ScoreConfigService } from './score-config.service';
import { RequirePermission } from '@/common/access/access.decorators';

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

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateScoreConfigDto) {
    return this.scoreConfigService.create(createDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateScoreConfigDto,
  ) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid score config id!');
    }
    return this.scoreConfigService.updateById(id.trim(), updateDto);
  }

  @Get('delete-check/:id')
  @HttpCode(HttpStatus.OK)
  getDeleteStatus(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid score config id!');
    }
    return this.scoreConfigService.getDeleteStatus(id.trim());
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid score config id!');
    }
    return this.scoreConfigService.deleteById(id.trim());
  }
}
