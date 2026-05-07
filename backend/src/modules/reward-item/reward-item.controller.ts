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
} from '@nestjs/common';
import { RewardItemService } from './reward-item.service';
import {
  CreateRewardItemDto,
  UpdateRewardItemDto,
} from './dto/reward-item.dto';

@Controller('reward-item')
export class RewardItemController {
  constructor(private readonly rewardItemService: RewardItemService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.rewardItemService.findById(id.trim());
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
