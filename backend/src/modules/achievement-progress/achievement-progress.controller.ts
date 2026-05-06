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
  UnauthorizedException,
} from '@nestjs/common';
import { AchievementProgressService } from './achievement-progress.service';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from './dto/achievement-progress.dto';
import type { Request } from 'express';

@Controller('achievement-progress')
export class AchievementProgressController {
  constructor(
    private readonly achmtProgressService: AchievementProgressService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.achmtProgressService.findById(id.trim());
  }

  @Get('user')
  @HttpCode(HttpStatus.OK)
  async findByUserId(
    @Query('id') id: string,
    @Query('achmt_id') achmt_id: string,
    @Req() req: Request,
  ) {
    return await this.achmtProgressService.getUserAchmts(
      id ?? req.user.id,
      achmt_id,
    );
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createAchmtProgressDto: CreateAchmtProgressDto) {
    return this.achmtProgressService.create(createAchmtProgressDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateAchmtProgressDto: UpdateAchmtProgressDto,
  ) {
    return this.achmtProgressService.updateById(id, updateAchmtProgressDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.achmtProgressService.deleteById(id.trim());
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedAchievement() {
    return this.achmtProgressService.seedAchievement();
  }
}
