import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';

/** Query for `GET /config/client` (public: called before login). */
export class ClientConfigQueryDto {
  /** Client build number; selects the maintenance / update-required row. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  build?: number;

  /** Language for player-facing messages; English when omitted. */
  @IsOptional()
  @IsEnum(Language)
  lang?: Language;
}
