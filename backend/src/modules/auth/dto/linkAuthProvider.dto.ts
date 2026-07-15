import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { IsIn, IsNotEmpty, IsString, ValidateIf } from 'class-validator';

export class LinkAuthProviderDto {
  @IsNotEmpty()
  @IsIn([AuthType.GOOGLE, AuthType.FACEBOOK, AuthType.APPLE])
  authType: AuthType;

  @ValidateIf((dto) => dto.authType === AuthType.FACEBOOK)
  @IsNotEmpty()
  @IsString()
  access_token?: string;

  @ValidateIf((dto) => dto.authType === AuthType.GOOGLE)
  @IsNotEmpty()
  @IsString()
  auth_code?: string;
}

export class UnlinkAuthProviderDto {
  @IsNotEmpty()
  @IsIn([AuthType.GOOGLE, AuthType.FACEBOOK, AuthType.APPLE])
  authType: AuthType;
}
