import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  Query,
  Req,
} from '@nestjs/common';
import { AchievementProgressService } from './achievement-progress.service';
import type { FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';

@Controller('achievement-progress')
export class AchievementProgressController {
  constructor(
    private readonly achmtProgressService: AchievementProgressService,
  ) {}

  /** Unity achievements screen: tiers, progress, and rewards for the signed-in user. */
  @Get('user')
  @HttpCode(HttpStatus.OK)
  async findByUserId(@Req() req: FastifyRequest) {
    return await this.achmtProgressService.getUserAchmts(req.user);
  }

  /** Migration helper: reset and recreate empty achievement-progress per user. */
  // TODO: remove it on production
  @AdminOnly()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedAchievement() {
    return this.achmtProgressService.seedAchievement();
  }
}
