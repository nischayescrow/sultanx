import {
  IsMongoId,
  IsNotEmpty,
  IsNumberString,
  IsString,
} from 'class-validator';

export class FriendRequestSendDto {
  @IsNotEmpty()
  @IsString()
  sender_id: string;

  @IsNotEmpty()
  @IsString()
  receiver_id: string;
}

export class FriendRequestRespondDto {
  @IsNotEmpty()
  @IsMongoId()
  requestId: string;
}

export class UnderMaintenanceStatusDto {
  @IsNotEmpty()
  @IsNumberString()
  version: string;
}
