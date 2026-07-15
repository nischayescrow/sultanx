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
