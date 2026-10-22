import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsMongoId,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Language } from '@/types/common.type';
import { DevicePlatform, PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  MAX_DATA_PAIRS,
  MAX_DIRECT_PLAYERS,
} from '../push-notification.constants';
import {
  PushAudienceType,
  PushRepeat,
  PushScheduleMode,
} from '../schemas/notification-campaign.schema';

const DATA_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const NT_ID = /^NT-\d{3}$/;
const VARIANT = /^[A-Z]$/;

export class PushDataPairDto {
  @IsString()
  @Matches(DATA_KEY, {
    message: 'Data key must start with a letter and use letters, numbers, _ or -',
  })
  key: string;

  @IsString()
  @MaxLength(300)
  value: string;
}

export class PushContentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  titleEn: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  bodyEn: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  titleAr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  bodyAr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  deepLink?: string;

  @IsOptional()
  @ValidateIf((_, value) => typeof value === 'string' && value.trim().length > 0)
  @IsString()
  @MaxLength(1000)
  @Matches(/^https:\/\/\S+$/i, {
    message: 'Image link must be a public https URL',
  })
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DATA_PAIRS)
  @ValidateNested({ each: true })
  @Type(() => PushDataPairDto)
  data?: PushDataPairDto[];
}

export class PushPlayerFilterDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsEnum(PlayerRankNo, { each: true })
  @Type(() => Number)
  ranks?: PlayerRankNo[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  @Type(() => Number)
  levelMin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  @Type(() => Number)
  levelMax?: number;

  @IsOptional()
  @IsIn([3, 7, 14, 30])
  @Type(() => Number)
  inactiveDays?: number;

  @IsOptional()
  @IsEnum(DevicePlatform)
  @Type(() => Number)
  platform?: DevicePlatform;

  @IsOptional()
  @IsEnum(Language)
  language?: Language;

  @IsOptional()
  @IsBoolean()
  tutorialIncomplete?: boolean;

  @IsOptional()
  @IsBoolean()
  notInCrew?: boolean;
}

export class CampaignBuilderDto extends PushContentDto {
  @Matches(NT_ID, { message: 'Choose a notification type' })
  ntId: string;

  @Matches(VARIANT, { message: 'Choose a template variant' })
  variant: string;

  @IsOptional()
  @Matches(VARIANT, { message: 'Choose a second template variant' })
  variantB?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99)
  @Type(() => Number)
  splitPercent?: number;

  @IsOptional()
  @IsEnum(PushScheduleMode)
  @Type(() => Number)
  scheduleMode?: PushScheduleMode;

  @IsOptional()
  @IsEnum(PushRepeat)
  @Type(() => Number)
  repeatEvery?: PushRepeat;

  @IsOptional()
  @IsBoolean()
  localTime?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  holdoutPercent?: number;
}

export class SavePushDraftDto extends CampaignBuilderDto {
  @IsOptional()
  @IsEnum(PushAudienceType)
  @Type(() => Number)
  audienceType?: PushAudienceType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DIRECT_PLAYERS)
  @IsMongoId({ each: true })
  playerIds?: string[];

  @IsOptional()
  @IsMongoId()
  groupId?: string;

  @IsOptional()
  @IsMongoId()
  crewId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PushPlayerFilterDto)
  playerFilter?: PushPlayerFilterDto;

  @IsOptional()
  @Matches(/^SG-\d{2}$/, { message: 'Choose a segment' })
  segmentId?: string;

  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;
}

export class ReturnCampaignDto {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  comment: string;
}

export class CampaignVariableDto {
  @Matches(/^[a-zA-Z_][a-zA-Z0-9_]*$/, {
    message: 'Variable name is invalid',
  })
  key: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  value: string;
}

export class ApproveCampaignDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CampaignVariableDto)
  variables?: CampaignVariableDto[];
}

export class SendPushDto extends CampaignBuilderDto {
  @IsOptional()
  @IsMongoId()
  id?: string;

  @IsOptional()
  @IsUUID('4')
  idempotencyKey?: string;

  @IsEnum(PushAudienceType)
  @Type(() => Number)
  audienceType: PushAudienceType;

  @ValidateIf((dto: SendPushDto) => dto.audienceType === PushAudienceType.PLAYERS)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DIRECT_PLAYERS)
  @IsMongoId({ each: true })
  playerIds?: string[];

  @ValidateIf((dto: SendPushDto) => dto.audienceType === PushAudienceType.GROUP)
  @IsMongoId()
  groupId?: string;

  @ValidateIf((dto: SendPushDto) => dto.audienceType === PushAudienceType.CREW)
  @IsMongoId()
  crewId?: string;

  @ValidateIf((dto: SendPushDto) => dto.audienceType === PushAudienceType.FILTER)
  @ValidateNested()
  @Type(() => PushPlayerFilterDto)
  playerFilter?: PushPlayerFilterDto;

  @ValidateIf((dto: SendPushDto) => dto.audienceType === PushAudienceType.SEGMENT)
  @Matches(/^SG-\d{2}$/, { message: 'Choose a segment' })
  segmentId?: string;

  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export class TestPushDto {
  @Matches(NT_ID, { message: 'Choose a notification type' })
  ntId: string;

  @Matches(VARIANT, { message: 'Choose a template variant' })
  variant: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CampaignVariableDto)
  variables?: CampaignVariableDto[];

  @IsUUID('4')
  idempotencyKey: string;

  @IsMongoId()
  userId: string;
}

export class CreateTestPhoneDto {
  @IsMongoId()
  userId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  label: string;
}

export class KillSwitchDto {
  @IsBoolean()
  enabled: boolean;

  @IsString()
  @MinLength(1)
  @MaxLength(280)
  reason: string;

  /** Asked again on every flip (decision 2026-10-22, replaces 2FA). */
  @IsString()
  @MaxLength(128)
  password: string;
}

export class GuardrailCategoriesDto {
  @IsBoolean()
  Economy: boolean;

  @IsBoolean()
  Progression: boolean;

  @IsBoolean()
  LiveOps: boolean;

  @IsBoolean()
  Social: boolean;

  @IsBoolean()
  Monetization: boolean;
}

export class UpdateGuardrailsDto {
  @ValidateNested()
  @Type(() => GuardrailCategoriesDto)
  categories: GuardrailCategoriesDto;

  @IsInt()
  @Min(0)
  @Max(20)
  @Type(() => Number)
  dailyCap: number;

  @IsInt()
  @Min(0)
  @Max(50)
  @Type(() => Number)
  weeklyCap: number;

  @Matches(CLOCK, { message: 'Quiet hours use 24-hour HH:mm' })
  quietStart: string;

  @Matches(CLOCK, { message: 'Quiet hours use 24-hour HH:mm' })
  quietEnd: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsISO8601()
  ramadanStart?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsISO8601()
  ramadanEnd?: string | null;

  @Matches(CLOCK, { message: 'The Ramadan window uses 24-hour HH:mm' })
  ramadanWindowStart: string;

  @Matches(CLOCK, { message: 'The Ramadan window uses 24-hour HH:mm' })
  ramadanWindowEnd: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  fallbackTimezone: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsISO8601()
  dropNight?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsISO8601()
  seasonEnd?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(280)
  reason: string;
}

export class RescheduleCampaignDto {
  @IsISO8601()
  scheduledAt: string;
}

export class PreviewPushDto {
  @IsEnum(PushAudienceType)
  @Type(() => Number)
  audienceType: PushAudienceType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DIRECT_PLAYERS)
  @IsMongoId({ each: true })
  playerIds?: string[];

  @IsOptional()
  @IsMongoId()
  groupId?: string;

  @IsOptional()
  @IsMongoId()
  crewId?: string;

  @ValidateIf((dto: PreviewPushDto) => dto.audienceType === PushAudienceType.FILTER)
  @ValidateNested()
  @Type(() => PushPlayerFilterDto)
  playerFilter?: PushPlayerFilterDto;

  @IsOptional()
  @Matches(/^SG-\d{2}$/)
  segmentId?: string;
}

export class CreateNotificationGroupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(280)
  note?: string;
}

export class UpdateNotificationGroupDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(280)
  note?: string;
}

export class AddGroupMembersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DIRECT_PLAYERS)
  @IsMongoId({ each: true })
  userIds: string[];
}
