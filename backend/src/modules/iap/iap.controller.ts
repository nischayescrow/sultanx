import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '@/common/decorators/public.decorator';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '../user/schemas/user.schema';
import { IapVerifyDto } from './dto/iap.dto';
import { IapService } from './iap.service';
import { IapRtdnService } from './iap-rtdn.service';
import type { PubSubPushBody } from './types/iap.types';

/**
 * M18 · Payments: RG packs (STO-14). Client note:
 * docs/m18-iap-client-changes.md.
 */
@Controller('iap')
export class IapController {
  constructor(
    private readonly iap: IapService,
    private readonly rtdn: IapRtdnService,
  ) {}

  /** STO-14: the pack ladder (+ guest gate, VIP state, billing account id). */
  @Get('packs')
  packs(@Req() req: FastifyRequest) {
    return this.iap.packs(req.user);
  }

  /** Validate a Google Play purchase and grant its RG once (also the retry / restore path). */
  @Post('google/verify')
  @HttpCode(HttpStatus.OK)
  verifyGoogle(@Req() req: FastifyRequest, @Body() dto: IapVerifyDto) {
    return this.iap.verifyGoogle(req.user, dto);
  }

  /**
   * M18b: Captains flagged for human review (2+ RG pack refunds in 90 days;
   * Ashish 2026-11-23). Support + Admin, read only; no admin screen yet
   * (not in the GDD).
   */
  @AdminRead(UserRole.SUPPORT)
  @Get('admin/review-flags')
  reviewFlags(
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
  ) {
    return this.iap.reviewFlagList(limit, page);
  }

  /**
   * Play Real-time developer notifications via Pub/Sub push: authenticated
   * by the push OIDC token, not a player session. Google's body is not run
   * through the DTO whitelist.
   */
  @Public()
  @SkipThrottle({ short: true, default: true })
  @Post('google/rtdn')
  @HttpCode(HttpStatus.NO_CONTENT)
  async googleRtdn(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: PubSubPushBody,
  ) {
    await this.rtdn.handle(authorization, body);
  }
}
