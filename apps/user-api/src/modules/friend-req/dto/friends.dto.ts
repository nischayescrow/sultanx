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

/**
 * `GET /friends/blocks/hidden?ids=` (G07, Chat #16 / #26): up to 16 Captains
 * in the same match or room, comma-separated: 10-digit Player IDs (BF70 ·
 * TC-660: the id the client knows) or backend user ids.
 */
export class FriendHiddenQueryDto {
  @Matches(/^(?:[0-9a-f]{24}|\d{10})(?:,(?:[0-9a-f]{24}|\d{10})){0,15}$/i, {
    message: 'ids must be 1-16 comma-separated Player IDs or user ids',
  })
  ids: string;
}
