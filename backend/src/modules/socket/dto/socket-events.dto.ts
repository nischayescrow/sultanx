import { IsMongoId, IsNotEmpty, IsNumberString } from 'class-validator';

export class FriendRequestSendDto {
  @IsNotEmpty()
  @IsMongoId()
  sender_id: string;

  @IsNotEmpty()
  @IsMongoId()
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
