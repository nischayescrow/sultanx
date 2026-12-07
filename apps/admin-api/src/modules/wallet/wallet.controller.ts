import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { WalletService } from './wallet.service';
import { AdminCreditWalletDto } from './dto/wallet.dto';
import {
  AdminOnly,
  RequirePermission,
} from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/wallet')
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get('balances/:userId')
  @HttpCode(HttpStatus.OK)
  getBalances(@Param('userId') userId: string) {
    return this.walletService.getBalances(userId.trim());
  }

  /** ADMIN only, here and in DriftGame, which does the ledger write. */
  @AdminOnly()
  @Post('credit')
  @HttpCode(HttpStatus.OK)
  adminCredit(@Req() req: Request, @Body() dto: AdminCreditWalletDto) {
    return this.walletService.adminCredit(dto, req.headers.authorization);
  }
}
