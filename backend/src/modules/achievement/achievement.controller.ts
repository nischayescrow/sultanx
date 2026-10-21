import {
  BadRequestException,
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
} from '@nestjs/common';
import { AchievementService } from './achievement.service';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';
import { isObjectIdOrHexString } from 'mongoose';
import { RequirePermission } from '@/common/access/access.decorators';

const assertValidId = (id: string) => {
  if (!isObjectIdOrHexString(id.trim())) {
    throw new BadRequestException('Invalid achievement id!');
  }
};

@RequirePermission('progression')
@Controller('admin/achievement')
export class AchievementController {
  constructor(private readonly achievementService: AchievementService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    assertValidId(id);
    return this.achievementService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.achievementService.findAll(limit, page);
    }

    return this.achievementService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createAchievementDto: CreateAchievementDto) {
    return this.achievementService.create(createAchievementDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateAchievementDto: UpdateAchievementDto,
  ) {
    assertValidId(id);
    return this.achievementService.updateById(id.trim(), updateAchievementDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  disableById(@Param('id') id: string) {
    assertValidId(id);
    return this.achievementService.deleteById(id.trim());
  }
}
