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
import {
  AdminOnly,
  RequirePermission,
} from '@/common/access/access.decorators';
import { GameApiService } from '@/modules/game-api/game-api.service';

type Payload = Record<string, unknown>;

const user = (id: string) =>
  `/admin/qa/test-accounts/${encodeURIComponent(id)}`;

/**
 * M26d · ADM-17b Test account card (Customer Support #21, Currency #8). The
 * flag and the gifts live in DriftGame (`/admin/qa`), so every route forwards
 * the staff member's own token; DriftGame checks the role again, refuses real
 * accounts and writes the audit row (ADM-39).
 * - Status, item list, gifts: Admin or QA (`testAccounts`).
 * - The Test account switch: Admin only.
 */
@Controller('admin/test-accounts')
export class TestAccountsController {
  constructor(private readonly game: GameApiService) {}

  /** The flag, the real-purchase block and whether this server allows it. */
  @RequirePermission('testAccounts', 'read')
  @Get(':userId')
  status(@Req() req: Request, @Param('userId') userId: string) {
    return this.game.get(user(userId), req.headers.authorization);
  }

  /** Catalog items the gift form may give. */
  @RequirePermission('testAccounts', 'read')
  @Get('catalog/gift-items')
  giftItems(@Req() req: Request) {
    return this.game.get('/admin/qa/gift-items', req.headers.authorization);
  }

  /** Test account switch `{ on, reason }`: Admin only. */
  @AdminOnly()
  @Post(':userId/flag')
  @HttpCode(HttpStatus.OK)
  setFlag(
    @Req() req: Request,
    @Param('userId') userId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(user(userId), req.headers.authorization, {
      on: body.on,
      reason: body.reason,
    });
  }

  /** Give `{ rc?, rg?, lxp?, itemId?, reason, idempotencyKey }` to a test account. */
  @RequirePermission('testAccounts', 'write')
  @Post(':userId/gifts')
  @HttpCode(HttpStatus.OK)
  gift(
    @Req() req: Request,
    @Param('userId') userId: string,
    @Body() body: Payload,
  ) {
    return this.game.post(`${user(userId)}/gifts`, req.headers.authorization, {
      rc: body.rc,
      rg: body.rg,
      lxp: body.lxp,
      itemId: body.itemId,
      reason: body.reason,
      idempotencyKey: body.idempotencyKey,
    });
  }
}
