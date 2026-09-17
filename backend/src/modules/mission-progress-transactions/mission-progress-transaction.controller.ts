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
import { MissionProgressTransactionService } from './mission-progress-transaction.service';
import {
  ClaimMissionRewardDto,
  CompleteMissionDto,
  CreateMissionProgressTransactionDto,
  UpdateMissionProgressTransactionDto,
} from './dto/mission-progress-transaction.dto';

@Controller('mission-progress-transactions')
export class MissionProgressTransactionController {
  constructor(private readonly trxnService: MissionProgressTransactionService) {}

  /** Lookup completion/claim ledger row for one mission slot. */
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

  /** All mission reward transactions for a user. */
  @Get('list/:userId')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('userId') userId: string) {
    return this.trxnService.findByUserId(userId.trim());
  }

  /** Paginated mission transaction audit list. */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.trxnService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  /** Single transaction by Mongo id. */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.trxnService.findById(id.trim());
  }

  /** Records a manual mission progress transaction row. */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateMissionProgressTransactionDto) {
    return this.trxnService.create(createDto);
  }

  /** Marks a mission complete and links inventory grant when configured. */
  @Post('complete')
  @HttpCode(HttpStatus.OK)
  completeMission(@Body() dto: CompleteMissionDto) {
    return this.trxnService.completeMission(dto);
  }

  /** Claims mission reward credits after COMPLETED status. */
  @Post('claim')
  @HttpCode(HttpStatus.OK)
  claimReward(@Body() dto: ClaimMissionRewardDto) {
    return this.trxnService.claimReward(dto);
  }

  /** Admin patch on an existing transaction document. */
  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateMissionProgressTransactionDto,
  ) {
    return this.trxnService.updateById(id.trim(), updateDto);
  }

  /** Removes a mission progress transaction record. */
  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.trxnService.deleteById(id.trim());
  }
}
