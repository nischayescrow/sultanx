import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { RewardTransactionService } from './reward-transaction.service';

@Controller('reward-transaction')
export class RewardTransactionController {
  constructor(
    private readonly rewardTransactionService: RewardTransactionService,
  ) {}
}
