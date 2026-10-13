import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';
import { UserLiveStatus } from '@/modules/user/schemas/user.schema';

/** Matches UserLiveStatus ONLINE..IN_ROOM (schema lines 11–14). OFFLINE is server-owned. */
const CLIENT_SETTABLE_LIVE_STATUSES: UserLiveStatus[] = [
  UserLiveStatus.ONLINE,
  UserLiveStatus.IN_GAME,
  UserLiveStatus.IN_PRIVATE_ROOM,
  UserLiveStatus.IN_ROOM,
];

export class PlayerStatusSetDto {
  @IsInt()
  @IsEnum(UserLiveStatus)
  @IsIn(CLIENT_SETTABLE_LIVE_STATUSES)
  live_status: UserLiveStatus;

  /** Optional lobby/room context when live_status is a room state. */
  @IsOptional()
  @IsString()
  room_id?: string;
}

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

export class CrewJoinRequestDto {
  @IsNotEmpty()
  @IsMongoId()
  crewId: string;
}

export class CrewJoinRespondDto {
  @IsNotEmpty()
  @IsMongoId()
  requestId: string;

  @IsBoolean()
  accept: boolean;
}

export class CrewInviteSendDto {
  @IsNotEmpty()
  @Matches(/^\d{10}$/, { message: 'playerId must be a 10-digit playerId' })
  playerId: string;
}

export class CrewInviteRespondDto {
  @IsNotEmpty()
  @IsMongoId()
  requestId: string;

  @IsBoolean()
  accept: boolean;
}

export class UnderMaintenanceStatusDto {
  @IsNotEmpty()
  @IsNumberString()
  version: string;
}

export class PlateAuctionSubscribeDto {
  @IsNotEmpty()
  @IsMongoId()
  auctionId: string;
}
