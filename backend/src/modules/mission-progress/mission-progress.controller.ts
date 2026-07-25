import { Controller } from '@nestjs/common';
import { MissionProgressService } from './mission-progress.service';

// FUTURE: restore when re-enabling mission-progress APIs
// import {
//   Body, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query,
// } from '@nestjs/common';
// import {
//   CreateMissionProgressDto,
//   ReplaceProgressDto,
//   UpdateMissionProgressDto,
//   UpsertMissionProgressItemDto,
// } from './dto/mission-progress.dto';

/**
 * Mission-progress HTTP APIs are temporarily disabled (module isolated from AppModule).
 * Uncomment routes when battle-pass / mission work resumes.
 */
@Controller('mission-progress')
export class MissionProgressController {
  // Kept for DI when APIs are re-enabled
  constructor(private readonly missionProgressService: MissionProgressService) {
    void this.missionProgressService;
  }

  /*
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

  @Get('list/:userId')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('userId') userId: string) {
    return this.missionProgressService.findByUserId(userId.trim());
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.missionProgressService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.missionProgressService.findById(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateMissionProgressDto) {
    return this.missionProgressService.create(createDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateMissionProgressDto,
  ) {
    return this.missionProgressService.updateById(id.trim(), updateDto);
  }

  @Patch('replace-progress/:id')
  @HttpCode(HttpStatus.OK)
  replaceProgress(
    @Param('id') id: string,
    @Body() body: ReplaceProgressDto,
  ) {
    return this.missionProgressService.replaceProgress(id.trim(), body.progress);
  }

  @Patch('upsert-item/:id')
  @HttpCode(HttpStatus.OK)
  upsertProgressItem(
    @Param('id') id: string,
    @Body() body: UpsertMissionProgressItemDto,
  ) {
    return this.missionProgressService.upsertProgressItem(id.trim(), body.item);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.missionProgressService.deleteById(id.trim());
  }
  */
}
