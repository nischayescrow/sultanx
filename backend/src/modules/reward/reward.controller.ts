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
import { RewardService } from './reward.service';
import { CreateRewardDto, UpdateRewardDto } from './dto/reward.dto';

@Controller('admin/reward')
export class RewardController {
  constructor(private readonly rewardService: RewardService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.rewardService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.rewardService.findAll(limit, page);
    }

    return this.rewardService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createRewardItemDto: CreateRewardDto) {
    return this.rewardService.create(createRewardItemDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateRewardItemDto: UpdateRewardDto,
  ) {
    return this.rewardService.updateById(id, updateRewardItemDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.rewardService.deleteById(id.trim());
  }
}
