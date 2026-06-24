import { PartialType } from '@nestjs/mapped-types';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { FriendReqStatus } from '../schemas/friend-req.schema';

export class CreateFriendReqDto {
  @IsNotEmpty()
  @IsString()
  senderId: string;

  @IsNotEmpty()
  @IsString()
  receiverId: string;

  @IsOptional()
  @IsEnum(FriendReqStatus)
  status?: number;
}

export class UpdateFriendReqDto extends PartialType(CreateFriendReqDto) {}
