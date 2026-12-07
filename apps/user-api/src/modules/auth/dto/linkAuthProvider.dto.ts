import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';

export class LinkAuthProviderDto {
  @IsNotEmpty()
  @IsIn([AuthType.GOOGLE, AuthType.APPLE])
  authType: AuthType;

  /** Apple identity token (checked in AuthService.linkAuthProvider). */
  @IsOptional()
  @IsString()
  access_token?: string;

  @ValidateIf((dto) => dto.authType === AuthType.GOOGLE)
  @IsNotEmpty()
  @IsString()
  auth_code?: string;
}

export class UnlinkAuthProviderDto {
  @IsNotEmpty()
  @IsIn([AuthType.GOOGLE, AuthType.APPLE])
  authType: AuthType;
}
