import { PartialType } from '@nestjs/mapped-types';
import { IsEnum, IsMongoId, IsNotEmpty, IsOptional } from 'class-validator';
import { FriendReqStatus } from '../schemas/friend-req.schema';

export class CreateFriendReqDto {
  @IsNotEmpty()
  @IsMongoId()
  senderId: string;

  @IsNotEmpty()
  @IsMongoId()
  receiverId: string;

  @IsOptional()
  @IsEnum(FriendReqStatus)
  status?: number;
}

export class UpdateFriendReqDto extends PartialType(CreateFriendReqDto) {}
