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
import { Public } from '@/common/decorators/public.decorator';

@Controller('achievement-progress')
export class AchievementProgressController {
  constructor(
    private readonly achmtProgressService: AchievementProgressService,
  ) {}

  @Get('user')
  @HttpCode(HttpStatus.OK)
  async findByUserId(@Req() req: FastifyRequest) {
    return await this.achmtProgressService.getUserAchmts(req.user);
  }

  @Public()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedAchievement() {
    return this.achmtProgressService.seedAchievement();
  }
}
