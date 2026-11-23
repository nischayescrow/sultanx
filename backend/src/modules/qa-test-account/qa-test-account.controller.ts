import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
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

/**
 * BF9 §39 QA switch (dev / staging only; ADMIN only, one audit row per call).
 * No admin screen: QA calls these with a staff token.
 */
@Controller('admin/qa')
export class QaTestAccountController {
  constructor(private readonly qa: QaTestAccountService) {}

  /** Marks (`on: true`) or clears a QA test account. */
  @AdminOnly()
  @Post('test-accounts/:userId')
  @HttpCode(HttpStatus.OK)
  setTestAccount(
    @Param('userId') userId: string,
    @Body() body: SetTestAccountDto,
  ) {
    return this.qa.setTestAccount(userId, body.on, body.reason?.trim() || null);
  }

  /** "Grant all": the live-ops default set, for a test account only. */
  @AdminOnly()
  @Post('test-accounts/:userId/grant-all')
  @HttpCode(HttpStatus.OK)
  grantAll(@Param('userId') userId: string, @Body() body: QaGrantAllDto) {
    return this.qa.grantAll(userId, body.reason?.trim() || null);
  }
}
