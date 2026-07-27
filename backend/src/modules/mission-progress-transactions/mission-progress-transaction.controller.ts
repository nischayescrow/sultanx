import { Controller } from '@nestjs/common';
import { MissionProgressTransactionService } from './mission-progress-transaction.service';

// FUTURE: restore when re-enabling mission-progress-transaction APIs
// import {
//   Body, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query,
// } from '@nestjs/common';
// import {
//   ClaimMissionRewardDto,
//   CompleteMissionDto,
//   CreateMissionProgressTransactionDto,
//   UpdateMissionProgressTransactionDto,
// } from './dto/mission-progress-transaction.dto';

/**
 * Mission-progress-transaction HTTP APIs are temporarily disabled
 * (module isolated from AppModule). Uncomment routes when work resumes.
 */
@Controller('mission-progress-transactions')
export class MissionProgressTransactionController {
  // Kept for DI when APIs are re-enabled
  constructor(private readonly trxnService: MissionProgressTransactionService) {
    void this.trxnService;
  }

  /*
  @Get('list/:userId/season/:seasonId/mission/:missionId')
  @HttpCode(HttpStatus.OK)
  findByUserSeasonMission(
    @Param('userId') userId: string,
    @Param('seasonId') seasonId: string,
    @Param('missionId') missionId: string,
  ) {
    return this.trxnService.findByUserSeasonMission(
      userId.trim(),
      Number(seasonId),
      Number(missionId),
    );
  }

  @Get('list/:userId')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('userId') userId: string) {
    return this.trxnService.findByUserId(userId.trim());
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.trxnService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.trxnService.findById(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateMissionProgressTransactionDto) {
    return this.trxnService.create(createDto);
  }

  @Post('complete')
  @HttpCode(HttpStatus.OK)
  completeMission(@Body() dto: CompleteMissionDto) {
    return this.trxnService.completeMission(dto);
  }

  @Post('claim')
  @HttpCode(HttpStatus.OK)
  claimReward(@Body() dto: ClaimMissionRewardDto) {
    return this.trxnService.claimReward(dto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateMissionProgressTransactionDto,
  ) {
    return this.trxnService.updateById(id.trim(), updateDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.trxnService.deleteById(id.trim());
  }
  */
}
