import { PartialType } from '@nestjs/mapped-types';
import { CreateFriendReqDto } from './create-friend-req.dto';
import { IsEnum, IsOptional } from 'class-validator';
import { FriendReqStatus } from '../schemas/friend-req.schema';

export class UpdateFriendReqDto extends PartialType(CreateFriendReqDto) {
  @IsOptional()
  @IsEnum(FriendReqStatus)
  status?: number;
}
