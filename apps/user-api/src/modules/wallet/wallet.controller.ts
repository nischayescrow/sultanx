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
import { LedgerQueryDto } from './dto/wallet.dto';

/** Player wallet: balances are projections of the ledger (Handoff D4). */
@Controller('wallet')
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  /** RC / RG balances (plus legacy coins and tickets) for the signed-in player. */
  @Get('balances')
  @HttpCode(HttpStatus.OK)
  getBalances(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.walletService.getBalances(req.user);
  }

  /** The player's ledger rows, newest first, paged by `nextCursor`. */
  @Get('ledger')
  @HttpCode(HttpStatus.OK)
  getLedger(@Req() req: FastifyRequest, @Query() query: LedgerQueryDto) {
    if (!req.user) throw new UnauthorizedException();
    return this.walletService.getLedger(req.user, query);
  }
}
