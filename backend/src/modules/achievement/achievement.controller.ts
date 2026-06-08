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
} from '@nestjs/common';
import { AchievementService } from './achievement.service';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';

@Controller('admin/achievement')
export class AchievementController {
  constructor(private readonly achievementService: AchievementService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    // return this.achievementService.findById(id.trim());
    return this.achievementService.findByIdFullDoc(id.trim());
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

  // @Get('gamemode/:id')
  // @HttpCode(HttpStatus.OK)
  // findByGameMode(@Param('id') id: string) {
  //   return this.achievementService.findByGameMode(id);
  // }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() createAchievementDto: CreateAchievementDto) {
    await this.achievementService.create(createAchievementDto);

    return {
      message: 'Achievment created successfully',
    };
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  async updateById(
    @Param('id') id: string,
    @Body() updateAchievementDto: UpdateAchievementDto,
  ) {
    await this.achievementService.updateById(id, updateAchievementDto);

    return {
      message: 'Achievment updated successfully',
    };
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  async deleteById(@Param('id') id: string) {
    await this.achievementService.deleteById(id.trim());

    return {
      message: 'Achievment updated successfully',
    };
  }
}
