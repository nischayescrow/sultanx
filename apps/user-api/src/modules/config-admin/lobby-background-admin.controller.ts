import { Controller, Get } from '@nestjs/common';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { RemoteConfigService } from '@/modules/config/config.service';
import { ClockService } from '@/modules/clock/clock.service';
import {
  LOBBY_BACKGROUND_DEFAULT_KEY,
  LOBBY_BACKGROUNDS,
  liveLobbyBackground,
  nextLobbyBackground,
  type LiveLobbyBackground,
  type LobbyBackgroundDef,
  type LobbyBackgroundSchedule,
} from '@/modules/config/keys/lobby-background.schema';

export interface LobbyBackgroundsView {
  /** Backgrounds in the build (key + name), the default first (Lobby Config #33). */
  backgrounds: LobbyBackgroundDef[];
  default_key: string;
  /** Active `lobby_background` version. */
  version: number;
  /** What the Lobby shows now on the server clock (ADM-51 "Showing now"). */
  live: LiveLobbyBackground;
  /** The next schedule that has not started yet. */
  next: LobbyBackgroundSchedule | null;
  /** Server time used for `live` / `next`. */
  now: string;
}

/**
 * ADM-51 Lobby background · read side (BF42). Edits go through the generic
 * T35 routes (`config/admin/lobby_background/drafts`, `…/activate`), which
 * validate, check editors, write the audit row (who, old → new, when, reason)
 * and bump the client config ETag. This static path wins over `:key`.
 */
@Controller('config/admin')
export class LobbyBackgroundAdminController {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
  ) {}

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get('lobby-backgrounds')
  async backgrounds(): Promise<{ data: LobbyBackgroundsView }> {
    const now = this.clock.now();
    const active = await this.config.getActive('lobby_background', {
      fresh: true,
    });
    return {
      data: {
        backgrounds: LOBBY_BACKGROUNDS.map((b) => ({ ...b })),
        default_key: LOBBY_BACKGROUND_DEFAULT_KEY,
        version: active.version,
        live: liveLobbyBackground(active.payload, now),
        next: nextLobbyBackground(active.payload, now),
        now: now.toISOString(),
      },
    };
  }
}
