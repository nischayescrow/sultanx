import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  AuthProviderStatus,
  AuthType,
} from '../schemas/user-auth-provider.schema';

export class CreateUserAuthProviderDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsEnum(AuthType)
  authType: AuthType;

  @IsNotEmpty()
  @IsString()
  authId: string;

  @IsOptional()
  @IsString()
  email?: string | null;

  @IsOptional()
  @IsObject()
  metaData?: Record<string, any>;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  linkedAt?: Date;

  @IsOptional()
  @IsEnum(AuthProviderStatus)
  status?: AuthProviderStatus;
}

export class UpdateUserAuthProviderDto extends PartialType(
  CreateUserAuthProviderDto,
) {}
