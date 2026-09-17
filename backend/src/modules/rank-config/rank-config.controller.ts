import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Body,
  Query,
} from '@nestjs/common';
import { RankConfigService } from './rank-config.service';
import { RankXpCalculatorService } from './rank-xp-calculator.service';
import { RankXpPreviewDto } from './dto/rank-xp-preview.dto';
import { RankedMode, RankXpCalcInput } from './types/rank-xp.types';

@Controller('rank-config')
export class RankConfigController {
  constructor(
    private readonly rankConfigService: RankConfigService,
    private readonly rankXpCalculator: RankXpCalculatorService,
  ) {}

  // @Get('active')
  // @HttpCode(HttpStatus.OK)
  // getActive() {
  //   return this.rankConfigService.getActive();
  // }

  // @Get('findall')
  // @HttpCode(HttpStatus.OK)
  // findAll(@Query('limit') limit?: number, @Query('page') page?: number) {
  //   return this.rankConfigService.findAll(
  //     limit ? Number(limit) : 20,
  //     page ? Number(page) : 0,
  //   );
  // }

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id') id: string) {
  //   return this.rankConfigService.findById(id.trim());
  // }

  /** Dry-run RankXP calculator (no DB writes). */
  @Post('preview')
  @HttpCode(HttpStatus.OK)
  preview(@Body() body: RankXpPreviewDto) {
    const input = this.toCalcInput(body);
    return this.rankXpCalculator.preview(input);
  }

  /** Maps preview DTO fields into the calculator input shape per ranked mode. */
  private toCalcInput(body: RankXpPreviewDto): RankXpCalcInput {
    if (body.mode === RankedMode.DRIFT_DUEL) {
      return {
        mode: RankedMode.DRIFT_DUEL,
        outcome: body.outcome!,
        playerRank: body.playerRank,
        opponentRank: body.opponentRank!,
        playerDriftScore: body.playerDriftScore,
        opponentDriftScore: body.opponentDriftScore ?? 0,
        highestSingleDriftScore: body.highestSingleDriftScore,
        topSpeedKmh: body.topSpeedKmh,
        duelWinStreakBeforeMatch: body.duelWinStreakBeforeMatch ?? 0,
        exitKind: body.exitKind,
      };
    }

    return {
      mode: RankedMode.ELIMINATION,
      position: body.position!,
      lobbySize: body.lobbySize!,
      playerDriftScore: body.playerDriftScore,
      highestSingleDriftScore: body.highestSingleDriftScore,
      topSpeedKmh: body.topSpeedKmh,
      reachedFinal3: body.reachedFinal3 ?? false,
      playerRank: body.playerRank,
      peers: body.peers ?? [],
      quitAfterFinal3: body.quitAfterFinal3,
      exitKind: body.exitKind,
    };
  }
}
