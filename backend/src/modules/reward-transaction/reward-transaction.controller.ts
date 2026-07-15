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
} from '@nestjs/common';
import { RewardTransactionService } from './reward-transaction.service';
import {
  CreateRewardTrxnDto,
  UpdateRewardTrxnDto,
} from './dto/reward-transaction.dto';
import type { Request } from 'express';

@Controller('reward-trxn')
export class RewardTransactionController {
  constructor(private readonly rewardTrxnService: RewardTransactionService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.rewardTrxnService.findById(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createRewardItemDto: CreateRewardTrxnDto,
    @Req() req: Request,
  ) {
    if (req.user?.id) {
      createRewardItemDto.user_id = req.user.id;
    }

    return this.rewardTrxnService.create(createRewardItemDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateRewardTrxnDto: UpdateRewardTrxnDto,
  ) {
    return this.rewardTrxnService.updateById(id, updateRewardTrxnDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.rewardTrxnService.deleteById(id.trim());
  }
}
