import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { ReportReason } from '@/modules/player-report/schemas/player-report.schema';
import {
  AppealDecision,
  TicketCategory,
  TicketSource,
  TicketStatus,
} from '../types/support.types';

/** Screenshot cap: the request body limit is 256 KB and base64 adds a third. */
export const MAX_SCREENSHOT_BYTES = 140 * 1024;
export const MAX_SCREENSHOT_B64 = Math.ceil(MAX_SCREENSHOT_BYTES / 3) * 4;
export const MAX_LOG_CHARS = 16000;
export const SCREENSHOT_MIMES = ['image/jpeg', 'image/png'] as const;

/** Rule 5 auto-attached device and app version. */
export class TicketDeviceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  device: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  os: string;

  @Matches(/^[0-9A-Za-z.+_-]{1,32}$/, { message: 'app_version is invalid' })
  app_version: string;
}

/** Fields every ticket form shares (SET-16c, SET-17, SET-18). */
export class TicketBodyDto {
  @IsString()
  @Matches(/\S/, { message: 'description must not be empty' })
  @MaxLength(1000)
  description: string;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => TicketDeviceDto)
  device: TicketDeviceDto;

  /** Optional screenshot, base64 (rule 5). */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_SCREENSHOT_B64)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/, { message: 'screenshot must be base64' })
  screenshot?: string;

  @ValidateIf((o: TicketBodyDto) => o.screenshot !== undefined)
  @IsIn(SCREENSHOT_MIMES)
  screenshot_mime?: (typeof SCREENSHOT_MIMES)[number];

  /** Client log attached to the report (Module_Plan M13 T). */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LOG_CHARS)
  log?: string;
}

/** `POST /support/tickets`: SET-16c Contact and the SET-18 / 18b popups. */
export class CreateTicketDto extends TicketBodyDto {
  @IsEnum(TicketCategory)
  category: TicketCategory;

  @IsOptional()
  @IsIn([
    TicketSource.HELP,
    TicketSource.REPORT_MATCH,
    TicketSource.REPORT_PURCHASE,
  ])
  source?: TicketSource;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'match_id is invalid' })
  match_id?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9._:-]{1,128}$/, { message: 'order_id is invalid' })
  order_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  item?: string;
}

/** `GET /support/tickets`. */
export class TicketListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

/** `GET /support/admin/tickets` and `/support/admin/appeals`. */
export class AdminTicketQueryDto {
  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @IsEnum(TicketCategory)
  category?: TicketCategory;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/** ADM-21b Reply + state + Send reply. */
export class AdminReplyDto {
  @IsString()
  @Matches(/\S/, { message: 'text must not be empty' })
  @MaxLength(2000)
  text: string;

  @IsIn([TicketStatus.IN_REVIEW, TicketStatus.RESOLVED])
  status: TicketStatus;
}

/** ADM-20 Uphold / Reverse with the reply to the player. */
export class AppealDecisionDto {
  @IsEnum(AppealDecision)
  decision: AppealDecision;

  @IsString()
  @Matches(/\S/, { message: 'text must not be empty' })
  @MaxLength(2000)
  text: string;
}

/** ADM-18b Suspend. The lengths on offer are a GDD gap (Ashish). */
export class SuspendCaseDto {
  @IsBoolean()
  permanent: boolean;

  @ValidateIf((o: SuspendCaseDto) => o.permanent === false)
  @IsInt()
  @Min(1)
  @Max(3650)
  duration_days?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/**
 * Users → Block (Customer Support rule 17): a ban is a suspension case with no
 * end date, and it needs a reason category (shown on APP-12).
 */
export class BanPlayerDto {
  @IsEnum(ReportReason)
  reason: ReportReason;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/**
 * BF34a NEW-11 · ADM-17b Unblock (reply #16): the reason is required and
 * kept in the audit log (ADM-39); it is never shown to the Captain.
 */
export class UnblockPlayerDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

/** `GET /support/help` and `/support/legal` (public: shown before sign-in). */
export class ContentQueryDto {
  @IsOptional()
  @IsEnum(Language)
  lang?: Language;
}

/** M21 · ADM-18b Remove Username (Customer Support #9). */
export class RemoveUsernameDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

/** M21 · ADM-21b Grant Rename Card: one key per click (a retry is one grant). */
export class GrantRenameCardDto {
  @IsString()
  @Matches(/^[A-Za-z0-9:_.-]{8,100}$/)
  idempotencyKey: string;
}

/**
 * BF34a #10 · ADM-17b Grant Rename Card by player (Customer Support #9:
 * support's only grant). One key per click; the reason is required and kept
 * on the card's audit row and the admin audit log.
 */
export class GrantPlayerRenameCardDto extends GrantRenameCardDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
