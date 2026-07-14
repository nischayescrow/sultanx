import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  CreateAchievementProgressDto,
  UpdateAchievementProgressDto,
} from './dto/achievement-progress.dto';
import { AchievementProgressService } from './achievement-progress.service';

@Controller('achievement-progress')
export class AchievementProgressController {
  constructor(
    private readonly achievementProgressService: AchievementProgressService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.achievementProgressService.findById(id);
  }

  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Query('id') id: string | undefined, @Req() request: Request) {
    const userId = id ?? request.user?.id;
    if (!userId) throw new BadRequestException('User id is required.');
    return this.achievementProgressService.getUserAchmts(userId);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateAchievementProgressDto) {
    return this.achievementProgressService.create(dto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() dto: UpdateAchievementProgressDto,
  ) {
    return this.achievementProgressService.updateById(id, dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.achievementProgressService.deleteById(id);
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedAchievement(
    @Query('batchSize', new DefaultValuePipe(1000), ParseIntPipe)
    batchSize: number,
  ) {
    return this.achievementProgressService.seedAchievement(batchSize);
  }
}
