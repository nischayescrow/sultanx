import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { BattlePassService } from './battle-pass.service';
import {
  BuyCatchUpDto,
  BuyPremiumDto,
  ClaimTierDto,
  DevGrantDto,
  PassRefDto,
} from './dto/battle-pass.dto';

/**
 * M23 Battle Pass (PRG-07…11, PST-10, FTU-07). Every number is the
 * server's; the client never sends BPXP, tiers or prices.
 */
@Controller('battle-pass')
export class BattlePassController {
  constructor(private readonly service: BattlePassService) {}

  private user(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** The active pass, the grace-week pass and the next pass for this Captain. */
  @Get('state')
  @HttpCode(HttpStatus.OK)
  state(@Req() req: FastifyRequest) {
    return this.service.getView(this.user(req));
  }

  @Post('claim')
  @HttpCode(HttpStatus.OK)
  claim(@Req() req: FastifyRequest, @Body() body: ClaimTierDto) {
    return this.service.claim(
      this.user(req),
      body.passId,
      body.track,
      body.tier,
    );
  }

  /** Every reached, unclaimed reward on both tracks (PST-10 "Claim all"). */
  @Post('claim-all')
  @HttpCode(HttpStatus.OK)
  claimAll(@Req() req: FastifyRequest, @Body() body: PassRefDto) {
    return this.service.claimAll(this.user(req), body.passId);
  }

  @Post('premium')
  @HttpCode(HttpStatus.OK)
  premium(@Req() req: FastifyRequest, @Body() body: BuyPremiumDto) {
    return this.service.buyPremium(
      this.user(req),
      body.passId,
      body.idempotencyKey,
    );
  }

  /** PRG-08d Premium Plus: Premium + 10 tiers (Rules #5a). Price / tiers from config, never from the client. */
  @Post('premium-plus')
  @HttpCode(HttpStatus.OK)
  premiumPlus(@Req() req: FastifyRequest, @Body() body: BuyPremiumDto) {
    return this.service.buyPremiumPlus(
      this.user(req),
      body.passId,
      body.idempotencyKey,
    );
  }

  @Post('catch-up')
  @HttpCode(HttpStatus.OK)
  catchUp(@Req() req: FastifyRequest, @Body() body: BuyCatchUpDto) {
    return this.service.buyCatchUp(
      this.user(req),
      body.passId,
      body.option,
      body.idempotencyKey,
    );
  }

  /** Dev-only grant (BATTLE_PASS_DEV_GRANT=true outside production; 404 otherwise). */
  @Post('dev/grant')
  @HttpCode(HttpStatus.OK)
  devGrant(@Req() req: FastifyRequest, @Body() body: DevGrantDto) {
    return this.service.devGrant(this.user(req), body.passId, body);
  }
}
