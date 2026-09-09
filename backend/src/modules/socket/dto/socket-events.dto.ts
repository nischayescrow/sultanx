import {
  IsBoolean,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumberString,
  IsString,
  Matches,
  Min,
} from 'class-validator';

export class FriendRequestSendDto {
  @IsNotEmpty()
  @Matches(/^\d{10}$/, { message: 'receiver_id must be a 10-digit playerId' })
  receiver_id: string;
}

export class FriendRequestRespondDto {
  @IsNotEmpty()
  @IsMongoId()
  requestId: string;
}

export class RoomInviteSendDto {
  @IsNotEmpty()
  @Matches(/^\d{10}$/, { message: 'receiver_id must be a 10-digit playerId' })
  receiver_id: string;

  @IsNotEmpty()
  room_id: string;

  @IsInt()
  mode_type: number;

  @IsInt()
  max_players: number;

  @IsBoolean()
  has_password: boolean;
}

export class RoomInviteRespondDto {
  @IsNotEmpty()
  @IsString()
  invite_id: string;

  @IsBoolean()
  accepted: boolean;
}

export class UnderMaintenanceStatusDto {
  @IsNotEmpty()
  @IsNumberString()
  version: string;
}
