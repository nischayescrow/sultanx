import { DevicePlatform } from '@/modules/user/schemas/user.schema';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class GuestLoginDto {
  @IsNotEmpty()
  @IsString()
  auth_id: string;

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

export class FacebookLoginDto {
  @IsNotEmpty()
  @IsString()
  access_token: string;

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
