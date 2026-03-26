import { IsNotEmpty, IsString } from 'class-validator';

export class CreateFriendReqDto {
  @IsNotEmpty()
  @IsString()
  sender_id: string;

  @IsNotEmpty()
  @IsString()
  receiver_id: string;
}
