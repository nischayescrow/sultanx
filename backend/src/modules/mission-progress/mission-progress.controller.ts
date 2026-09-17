import {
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
import { MissionProgressService } from './mission-progress.service';
import {
  CreateMissionProgressDto,
  ReplaceProgressDto,
  UpdateMissionProgressDto,
  UpsertMissionProgressItemDto,
} from './dto/mission-progress.dto';

@Controller('mission-progress')
export class MissionProgressController {
  constructor(private readonly missionProgressService: MissionProgressService) {}

  /** Admin: one user's mission progress doc for a season. */
  @Get('list/:userId/season/:seasonId')
  @HttpCode(HttpStatus.OK)
  findByUserAndSeason(
    @Param('userId') userId: string,
    @Param('seasonId') seasonId: string,
  ) {
    return this.missionProgressService.findByUserAndSeason(
      userId.trim(),
      Number(seasonId),
    );
  }

  /** Admin: all mission-progress rows for a user across seasons. */
  @Get('list/:userId')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('userId') userId: string) {
    return this.missionProgressService.findByUserId(userId.trim());
  }

  /** Paginated mission-progress listing. */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.missionProgressService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  /** Loads mission-progress by Mongo id. */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.missionProgressService.findById(id.trim());
  }

  /** Creates a mission-progress container for a user+season. */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateMissionProgressDto) {
    return this.missionProgressService.create(createDto);
  }

  /** Partial update on mission-progress metadata. */
  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateMissionProgressDto,
  ) {
    return this.missionProgressService.updateById(id.trim(), updateDto);
  }

  /** Replaces the embedded progress array wholesale. */
  @Patch('replace-progress/:id')
  @HttpCode(HttpStatus.OK)
  replaceProgress(
    @Param('id') id: string,
    @Body() body: ReplaceProgressDto,
  ) {
    return this.missionProgressService.replaceProgress(
      id.trim(),
      body.progress,
    );
  }

  /** Merges one mission item into the progress array by missionId. */
  @Patch('upsert-item/:id')
  @HttpCode(HttpStatus.OK)
  upsertProgressItem(
    @Param('id') id: string,
    @Body() body: UpsertMissionProgressItemDto,
  ) {
    return this.missionProgressService.upsertProgressItem(
      id.trim(),
      body.item,
    );
  }

  /** Deletes a mission-progress document. */
  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.missionProgressService.deleteById(id.trim());
  }
}
