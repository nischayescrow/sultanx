import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { IapVerifyDto } from './dto/iap.dto';
import { VaultClaimDto } from './dto/subscription.dto';
import { SubscriptionService } from './subscription.service';

/**
 * M19 · Subscriptions: Falcon Vault, Royal Vault, Sultan's VIP Circle
 * (STO-21 / STO-22, LOB-05, LOB-06, LOB-01k). Client note:
 * docs/m19-subscriptions-client-changes.md. The client sends product ids and
 * purchase tokens only; every amount, state and date comes from the server.
 */
@Controller('iap')
export class SubscriptionController {
  constructor(private readonly subs: SubscriptionService) {}

  /**
   * STO-21 / STO-22: products, what the Captain holds, VIP's season rewards
   * and perks. BF16: optional `country` = the Play Billing store country
   * (ISO 3166-1 alpha-2), for the EX-013 Falcon Vault price test (EG + MA).
   */
  @Get('subscriptions')
  subscriptions(
    @Req() req: FastifyRequest,
    @Query('country') country?: string,
  ) {
    return this.subs.view(req.user, { country, expose: true });
  }

  /** Validate a Play subscription purchase and record / grant its term (also the restore path). */
  @Post('google/subscription/verify')
  @HttpCode(HttpStatus.OK)
  verify(@Req() req: FastifyRequest, @Body() dto: IapVerifyDto) {
    return this.subs.verifyGoogle(req.user, dto);
  }

  /** LOB-05: the vault pill / daily claim popup. */
  @Get('vaults')
  vaults(@Req() req: FastifyRequest) {
    return this.subs.vaults(req.user);
  }

  /** LOB-05: claim every ready day (banked days in one lump), one vault or both. */
  @Post('vaults/claim')
  @HttpCode(HttpStatus.OK)
  claim(@Req() req: FastifyRequest, @Body() dto: VaultClaimDto) {
    return this.subs.claim(req.user, dto.kind);
  }

  /** LOB-06a / 06b: the lobby offer card after a win (or none). */
  @Get('subscription-card')
  card(@Req() req: FastifyRequest, @Query('country') country?: string) {
    return this.subs.offerCard(req.user, { country });
  }

  /** LOB-06 ✕: 14 days of quiet. */
  @Post('subscription-card/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(@Req() req: FastifyRequest) {
    return this.subs.dismissCard(req.user);
  }
}
