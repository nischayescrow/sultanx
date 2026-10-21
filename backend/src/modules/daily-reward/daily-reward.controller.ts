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
  Req,
  Query,
} from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './dto/create-daily-reward.dto';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('progression')
@Controller('admin/reward')
export class DailyRewardController {
  constructor(private readonly dailyRewardService: DailyRewardService) {}

  // <=========================== Daily Rewards endpoints ===========================>

  @Get('daily-reward/find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.dailyRewardService.findById(id.trim());
  }

  @Get('daily-reward/findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit: number, @Query('page') page: number) {
    return this.dailyRewardService.findAll(limit, page);
  }

  @Get('daily-reward/search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length <= 0) {
      return this.dailyRewardService.findAll(limit, page);
    } else {
      return this.dailyRewardService.search(text, limit, page);
    }
  }

  @Post('daily-reward/create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDailyRewardDto: CreateDailyRewardDto) {
    return this.dailyRewardService.create(createDailyRewardDto);
  }

  @Patch('daily-reward/update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDailyRewardDto: UpdateDailyRewardDto,
  ) {
    return this.dailyRewardService.updateById(id.trim(), updateDailyRewardDto);
  }

  @Delete('daily-reward/delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.dailyRewardService.deleteById(id.trim());
  }
}
