import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { adminCreditBody } from './dto/admin-credit.schema';
import { WalletService } from './wallet.service';

/**
 * Wallet corrections from the admin website (MF1 A5). ADMIN only: Support
 * gets no RC/RG adjust (admin decisions 2026-10-22). The credit runs the
 * ledger policy like every other grant and is audited old → new.
 */
@Controller('wallet/admin')
export class WalletAdminController {
  constructor(private readonly walletService: WalletService) {}

  @AdminOnly()
  @Post('credit')
  @HttpCode(HttpStatus.OK)
  async credit(
    @Req() req: FastifyRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(adminCreditBody, body);
    return { data: await this.walletService.adminCredit(parsed, req.user) };
  }
}
