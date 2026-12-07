import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { POPUP_PLATFORMS, type PopupPlatform } from '../keys/popups.schema';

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

  /** Client platform; filters the Lobby popups (M05). Every platform when omitted. */
  @IsOptional()
  @IsIn(POPUP_PLATFORMS)
  platform?: PopupPlatform;
}
