import { IsEnum, IsNumber, IsOptional, IsString } from 'class-validator';
import { UserLiveStatus } from '../schemas/user.schema';

export class UpdateUserByClientDto {
  @IsOptional()
  @IsString()
  fcmToken?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  picture?: string;

  @IsOptional()
  @IsEnum(UserLiveStatus)
  liveStatus?: UserLiveStatus;

  @IsOptional()
  @IsNumber()
  tutorialProgress?: number;
}
