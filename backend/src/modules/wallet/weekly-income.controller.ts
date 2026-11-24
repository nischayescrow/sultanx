import {
  Controller,
  Get,
  HttpCode,
  Post,
  HttpStatus,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { WeeklyIncomeService } from './weekly-income.service';

/** M22 ECO-02 Weekly Income (Tycoon Economy R7). Display only; the ledger is the truth. */
@Controller('wallet')
export class WeeklyIncomeController {
  constructor(private readonly weeklyIncome: WeeklyIncomeService) {}

  /** This week vs last week by source, the last 4 weeks and the next payday. */
  @Get('weekly-income')
  @HttpCode(HttpStatus.OK)
  getWeeklyIncome(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.weeklyIncome.statement(req.user);
  }

  /** ECO-02a opened: clears the ECO-02c payday dot for this week (idempotent). */
  @Post('weekly-income/seen')
  @HttpCode(HttpStatus.OK)
  markSeen(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.weeklyIncome.markSeen(req.user);
  }
}
