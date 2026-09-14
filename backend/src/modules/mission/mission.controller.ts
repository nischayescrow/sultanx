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
import { CreateMissionDto, UpdateMissionDto } from './dto/mission.dto';
import { MissionService } from './mission.service';

@Controller('admin/mission')
export class MissionController {
  constructor(private readonly missionService: MissionService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid mission id!');
    }
    return this.missionService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.missionService.findAll(limit, page);
    }
    return this.missionService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateMissionDto) {
    return this.missionService.create(createDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateMissionDto,
  ) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid mission id!');
    }
    return this.missionService.updateById(id.trim(), updateDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid mission id!');
    }
    return this.missionService.deleteById(id.trim());
  }
}
