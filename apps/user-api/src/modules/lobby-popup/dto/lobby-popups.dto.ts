import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import {
  POPUP_PLATFORMS,
  type PopupPlatform,
} from '@/modules/config/keys/popups.schema';

/** Query for `GET /lobby/popups`. */
export class LobbyPopupsQueryDto {
  /** Client build; popups with a minimum build need it. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  build?: number;

  @IsOptional()
  @IsIn(POPUP_PLATFORMS)
  platform?: PopupPlatform;

  /** Text language; the session language when omitted. */
  @IsOptional()
  @IsEnum(Language)
  lang?: Language;
}

/** Body of `POST /lobby/popups/:id/shown`. */
export class PopupShownDto {
  /** Client-made id of this impression; a replay is counted once. */
  @IsUUID()
  impression_id: string;
}
