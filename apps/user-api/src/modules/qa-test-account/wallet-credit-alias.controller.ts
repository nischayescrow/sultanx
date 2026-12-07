import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { adminCreditBody } from '@/modules/wallet/dto/admin-credit.schema';
import { QaTestAccountService } from './qa-test-account.service';

/**
 * @deprecated Old admin wallet credit (MF1 A5). Maulik §87.3: one gift path,
 * so this is a thin alias of the M26d test-account gift
 * (`POST admin/qa/test-accounts/:userId/gifts`): ADMIN only, flagged test
 * accounts only, the reason on the gift's audit row (ADM-39). Same request
 * and answer as before; every use is logged. Remove once Nischay confirms
 * nothing calls it.
 */
@Controller('wallet/admin')
export class WalletCreditAliasController {
  constructor(private readonly qa: QaTestAccountService) {}

  @AdminOnly()
  @Post('credit')
  @HttpCode(HttpStatus.OK)
  @Header('Deprecation', 'true')
  async credit(
    @Req() req: FastifyRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(adminCreditBody, body);
    return { data: await this.qa.legacyCredit(parsed, req.user ?? null) };
  }
}
