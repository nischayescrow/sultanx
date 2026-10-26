import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  DeliveryEvent,
  NotifPermission,
  NotifPlatform,
} from '../types/notif.types';

/** IANA zone name as the device reports it (`Asia/Riyadh`). */
const TZ_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;

/**
 * `POST /v1/notif/tokens` (API sheet): register or refresh the device token.
 * `token` is the device's Firebase Installation ID (FID), which the Unity
 * SDK reports (`FirebaseMessaging.RegistrationReceived`); FCM sends to it.
 */
export class RegisterTokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token: string;

  @IsEnum(NotifPlatform)
  platform: NotifPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  app_version?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(TZ_NAME)
  tz_name?: string;

  /** Minutes east of UTC. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-720)
  @Max(840)
  tz_offset_min?: number;

  @IsOptional()
  @IsEnum(NotifPermission)
  permission?: NotifPermission;
}

/** `DELETE /v1/notif/tokens` on logout. */
export class UnregisterTokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token: string;
}

export class CategoryTogglesDto {
  @IsOptional() @IsBoolean() economy?: boolean;
  @IsOptional() @IsBoolean() progression?: boolean;
  @IsOptional() @IsBoolean() liveops?: boolean;
  @IsOptional() @IsBoolean() social?: boolean;
  @IsOptional() @IsBoolean() monetization?: boolean;
  @IsOptional() @IsBoolean() system?: boolean;
}

/** `PUT /v1/notif/preferences` (SET-07): master toggle, categories, OS permission. */
export class UpdatePreferencesDto {
  @IsOptional()
  @IsBoolean()
  push_enabled?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => CategoryTogglesDto)
  categories?: CategoryTogglesDto;

  /** OS permission the client detected (banner when off). */
  @IsOptional()
  @IsEnum(NotifPermission)
  permission?: NotifPermission;
}

/** `POST /v1/notif/events`: delivery tracking for a push (EV-032…035). */
export class DeliveryEventDto {
  @IsMongoId()
  send_id: string;

  @IsEnum(DeliveryEvent)
  event: DeliveryEvent;
}

/** Session-start time zone (also accepted on `POST /play-sessions`). */
export class SessionZoneDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(TZ_NAME)
  tz_name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-720)
  @Max(840)
  tz_offset_min?: number;
}
