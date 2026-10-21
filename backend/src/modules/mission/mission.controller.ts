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
import { SearchMissionQueryDto } from './dto/search-mission.dto';
import { MissionService } from './mission.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('progression')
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
  search(@Query() query: SearchMissionQueryDto) {
    return this.missionService.search(
      {
        text: query.text,
        seasonId: query.seasonId,
        type: query.type,
        taskType: query.taskType,
        mode: query.mode,
        difficulty: query.difficulty,
        isActive: query.isActive,
      },
      query.limit,
      query.page,
    );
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
