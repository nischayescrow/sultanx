import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/** `GET /profile/:playerId/stats` query. `season` = calendar season id or `all`. */
export class ProfileStatsQueryDto {
  @IsIn(['duel', 'elimination'])
  mode: 'duel' | 'elimination';

  @IsOptional()
  @Matches(/^(all|[1-9]\d{0,3})$/)
  season?: string;
}

/** `GET /profile/history` (own) and `GET /profile/:playerId/history` (any Captain, read-only) query. */
export class ProfileHistoryQueryDto {
  @IsIn(['duel', 'elimination', 'club'])
  mode: 'duel' | 'elimination' | 'club';

  @IsOptional()
  @IsIn(['matchmaking', 'custom'])
  source?: 'matchmaking' | 'custom';
}

/** `GET /profile/names/available` query (INV-07 live check, Garage #10): the typed name; rules checked by the service. */
export class ProfileNameCheckQueryDto {
  @IsString()
  @MaxLength(64)
  username: string;
}

/** `POST /profile/rename` body: the new Username (the rules are checked by the service). */
export class ProfileRenameDto {
  @IsString()
  @MaxLength(64)
  username: string;
}
