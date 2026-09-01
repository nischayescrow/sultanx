import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { WalletService } from './wallet.service';
import { WalletTransactionsQueryDto } from './dto/wallet.dto';

@Controller('wallet')
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  getWallet(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.walletService.getBalances(req.user);
  }

  @Get('transactions')
  @HttpCode(HttpStatus.OK)
  getTransactions(
    @Req() req: FastifyRequest,
    @Query() query: WalletTransactionsQueryDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.walletService.getTransactions(req.user, query);
  }
}
