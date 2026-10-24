import { IsIn, IsOptional, Matches } from 'class-validator';

/** `GET /profile/:playerId/stats` query. `season` = calendar season id or `all`. */
export class ProfileStatsQueryDto {
  @IsIn(['duel', 'elimination'])
  mode: 'duel' | 'elimination';

  @IsOptional()
  @Matches(/^(all|[1-9]\d{0,3})$/)
  season?: string;
}

/** `GET /profile/history` query (own history only). */
export class ProfileHistoryQueryDto {
  @IsIn(['duel', 'elimination', 'club'])
  mode: 'duel' | 'elimination' | 'club';

  @IsOptional()
  @IsIn(['matchmaking', 'custom'])
  source?: 'matchmaking' | 'custom';
}
