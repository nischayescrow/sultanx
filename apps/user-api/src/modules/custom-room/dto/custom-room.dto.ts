import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { CLUB_CHALLENGES } from '@/modules/match-settle/club/club-schedule';
import {
  ROOM_LIST_MODES,
  ROOM_MODES,
  ROOM_VISIBILITIES,
  type RoomListMode,
  type RoomMode,
  type RoomVisibility,
} from '../types/custom-room.types';

/** ROOM-01 list filter (R13: a mode tab, or `all`). */
export class ListRoomsDto {
  @IsIn(ROOM_LIST_MODES)
  mode: RoomListMode;
}

/** ROOM-02 (R4–R8): no room name; password for private rooms only. */
export class CreateRoomDto {
  @IsIn(ROOM_MODES)
  mode: RoomMode;

  @IsIn(ROOM_VISIBILITIES)
  visibility: RoomVisibility;

  /** R8: 4–8 characters (checked by the service, so the error has a code). */
  @IsOptional()
  @IsString()
  @Length(1, 32)
  password?: string;
}

/** ROOM-03: public rooms need nothing; private rooms the password (R16/R17). */
export class JoinRoomDto {
  @IsOptional()
  @IsString()
  @Length(1, 32)
  password?: string;
}

/** 10-digit Player ID (kick, invite, friend join). */
export class PlayerRefDto {
  @Matches(/^[0-9]{10}$/)
  player_id: string;
}

/** Drift Club R16: the host picks a challenge from the pool. */
export class ClubChallengeDto {
  @IsIn(CLUB_CHALLENGES)
  challenge_id: string;
}

/** 4-digit Room ID in the route. */
export const ROOM_CODE_PATTERN = /^[1-9][0-9]{3}$/;
