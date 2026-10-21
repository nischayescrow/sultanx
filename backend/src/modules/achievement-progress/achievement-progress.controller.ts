import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Body,
} from '@nestjs/common';
import {
  CreateAchievementProgressDto,
  UpdateAchievementProgressDto,
} from './dto/achievement-progress.dto';
import { AchievementProgressService } from './achievement-progress.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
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
  seedAchievement() {
    return this.achievementProgressService.seedAchievement();
  }
}
