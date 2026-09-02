import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { WalletService } from './wallet.service';
import { AdminCreditWalletDto } from './dto/wallet.dto';

@Controller('admin/wallet')
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get('balances/:userId')
  @HttpCode(HttpStatus.OK)
  getBalances(@Param('userId') userId: string) {
    return this.walletService.getBalances(userId.trim());
  }

  @Post('credit')
  @HttpCode(HttpStatus.OK)
  adminCredit(@Body() dto: AdminCreditWalletDto) {
    return this.walletService.adminCredit(dto);
  }
}
