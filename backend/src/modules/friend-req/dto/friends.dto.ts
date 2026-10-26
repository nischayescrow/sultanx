import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** `GET /friends/search?q=` (SOC-09g): exact Username or 10-digit Player ID. */
export class FriendSearchQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  q: string;
}

/** `POST /friends/requests` (Add friend). */
export class FriendSendDto {
  @Matches(/^\d{10}$/, { message: 'player_id must be a 10-digit Player ID' })
  player_id: string;
}

/** `POST /friends/blocks` (SOC-09k, SOC-10b). */
export class FriendBlockDto {
  @Matches(/^\d{10}$/, { message: 'player_id must be a 10-digit Player ID' })
  player_id: string;
}
