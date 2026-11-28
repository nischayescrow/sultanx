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
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { QaTestAccountService } from './qa-test-account.service';

export class SetTestAccountDto {
  @IsBoolean()
  on: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class QaGrantAllDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/** ADM-17b gift form (Currency #8): RC, RG, LXP and/or one item, with a reason. */
export class TestGiftDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  rc?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  rg?: number;

  /** Level XP (Currency #8, Server & Backend #12): level-ups and level rewards as normal. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  lxp?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  itemId?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  idempotencyKey: string;
}

/**
 * Test accounts (M26d; ADM-17b, ADM-47 QA role). Flag and gifts on every
 * environment (Maulik §87.1); "grant all" dev / staging only.
 * - The flag and "grant all": ADMIN only.
 * - Status, the item list and gifts: ADMIN or QA (QA has no game rights).
 * Every change writes an audit row (ADM-39).
 */
@Controller('admin/qa')
export class QaTestAccountController {
  constructor(private readonly qa: QaTestAccountService) {}

  /** ADM-17b card: flag, real-purchase block, environment gate. */
  @AdminRead(UserRole.QA)
  @Get('test-accounts/:userId')
  status(@Param('userId') userId: string) {
    return this.qa.status(userId);
  }

  /** Items the gift form may give. */
  @AdminRead(UserRole.QA)
  @Get('gift-items')
  giftItems() {
    return { items: this.qa.giftItems() };
  }

  /** Marks (`on: true`) or clears a test account. */
  @AdminOnly()
  @Post('test-accounts/:userId')
  @HttpCode(HttpStatus.OK)
  setTestAccount(
    @Param('userId') userId: string,
    @Body() body: SetTestAccountDto,
  ) {
    return this.qa.setTestAccount(userId, body.on, body.reason?.trim() || null);
  }

  /** Gives RC / RG / LXP / an item to a test account (never a real one). */
  @AdminOnly(UserRole.QA)
  @Post('test-accounts/:userId/gifts')
  @HttpCode(HttpStatus.OK)
  gift(
    @Req() req: FastifyRequest,
    @Param('userId') userId: string,
    @Body() body: TestGiftDto,
  ) {
    return this.qa.gift(
      userId,
      {
        rc: body.rc,
        rg: body.rg,
        lxp: body.lxp,
        itemId: body.itemId,
        reason: body.reason.trim(),
        idempotencyKey: body.idempotencyKey,
      },
      req.user ?? null,
    );
  }

  /** "Grant all": the live-ops default set, for a test account only. */
  @AdminOnly()
  @Post('test-accounts/:userId/grant-all')
  @HttpCode(HttpStatus.OK)
  grantAll(@Param('userId') userId: string, @Body() body: QaGrantAllDto) {
    return this.qa.grantAll(userId, body.reason?.trim() || null);
  }
}
