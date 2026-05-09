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
import { RewardItemService } from './reward-item.service';
import {
  CreateRewardItemDto,
  UpdateRewardItemDto,
} from './dto/reward-item.dto';

@Controller('admin/reward-item')
export class RewardItemController {
  constructor(private readonly rewardItemService: RewardItemService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.rewardItemService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.rewardItemService.findAll(limit, page);
    }

    return this.rewardItemService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createRewardItemDto: CreateRewardItemDto) {
    return this.rewardItemService.create(createRewardItemDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateRewardItemDto: UpdateRewardItemDto,
  ) {
    return this.rewardItemService.updateById(id, updateRewardItemDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.rewardItemService.deleteById(id.trim());
  }
}
