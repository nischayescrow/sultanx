import { DevicePlatform } from '@/modules/user/schemas/user.schema';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * Guest sign-in.
 * - No `auth_id`: server creates the guest and returns `guest_id` + `guest_secret` (store both securely).
 * - `auth_id` + `guest_secret`: returning guest; secret is verified against its stored hash.
 * - `auth_id` only: legacy client path, allowed while GUEST_LEGACY_LOGIN=true and the account has no secret yet;
 *   `claim_secret: true` issues a secret on that login and closes the legacy path for the account.
 */
export class GuestLoginDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  auth_id?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  guest_secret?: string;

  @IsOptional()
  @IsBoolean()
  claim_secret?: boolean;

  @IsOptional()
  @IsEnum(DevicePlatform)
  primaryPlatform?: DevicePlatform;
}

export class GoogleLoginDto {
  @IsNotEmpty()
  @IsString()
  auth_code: string;

  @IsOptional()
  @IsEnum(DevicePlatform)
  primaryPlatform?: DevicePlatform;
}

export class AppleLoginDto {
  @IsNotEmpty()
  @IsString()
  identity_token: string;

  // Apple sends the user's name only on the very first sign-in,
  // and only client-side (never inside the identity token).
  @IsOptional()
  @IsString()
  first_name?: string;

  @IsOptional()
  @IsString()
  last_name?: string;

  @IsOptional()
  @IsEnum(DevicePlatform)
  primaryPlatform?: DevicePlatform;
}
