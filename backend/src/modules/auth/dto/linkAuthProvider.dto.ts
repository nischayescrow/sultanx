import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { IsEnum, IsNotEmpty, IsString, ValidateIf } from 'class-validator';

export class LinkAuthProviderDto {
  @IsNotEmpty()
  @IsEnum(AuthType)
  authType: AuthType;

  @IsNotEmpty()
  @IsString()
  userId: string;

  @ValidateIf((dto) => dto.authType === AuthType.FACEBOOK)
  @IsNotEmpty()
  @IsString()
  access_token?: string;

  @ValidateIf((dto) => dto.authType === AuthType.GOOGLE)
  @IsNotEmpty()
  @IsString()
  auth_code?: string;
}
