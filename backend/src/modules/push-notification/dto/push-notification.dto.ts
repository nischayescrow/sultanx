import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsISO8601,
  IsMongoId,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  MAX_DATA_PAIRS,
  MAX_DIRECT_PLAYERS,
} from '../push-notification.constants';
import { PushAudienceType } from '../schemas/notification-campaign.schema';

const DATA_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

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
  @IsArray()
  @ArrayMaxSize(MAX_DATA_PAIRS)
  @ValidateNested({ each: true })
  @Type(() => PushDataPairDto)
  data?: PushDataPairDto[];
}

export class SavePushDraftDto extends PushContentDto {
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
  @IsISO8601()
  scheduledAt?: string;
}

export class SendPushDto extends PushContentDto {
  @IsOptional()
  @IsMongoId()
  id?: string;

  @ValidateIf((dto: SendPushDto) => !dto.id)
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

  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;
}

export class TestPushDto extends PushContentDto {
  @IsUUID('4')
  idempotencyKey: string;

  @IsMongoId()
  userId: string;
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
