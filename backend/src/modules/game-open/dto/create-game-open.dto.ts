import { IsDateString, IsMongoId, IsOptional } from 'class-validator';

/** Internal patch of an existing open-log row (not client-facing). */
export class UpdateGameOpenLogDto {
  lastOpenedAt?: Date;
}

/**
 * POST /game-open/create body.
 * `user_id` / `lastOpenedAt` are accepted so clients can send them without
 * failing whitelist validation — values are ignored; auth token + server time win.
 */
export class CreateGameOpenDto {
  @IsOptional()
  @IsMongoId()
  user_id?: string;

  @IsOptional()
  @IsDateString()
  lastOpenedAt?: string;
}
