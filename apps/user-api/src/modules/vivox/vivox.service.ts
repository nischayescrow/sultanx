import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '@/modules/redis/redis.service';
import { UserService } from '@/modules/user/user.service';
import { VivoxTokenDto } from './dto/vivox-token.dto';
import {
  VIVOX_ACTIONS,
  VIVOX_ALLOWED_ACTIONS,
  VivoxAction,
  clampVivoxTtl,
  signVivoxToken,
  vivoxChannelKind,
  vivoxChannelOf,
  vivoxUserOf,
} from './vivox-token';

export const VIVOX_ERRORS = {
  BAD_REQUEST: 'VIVOX_BAD_REQUEST',
  FROM_MISMATCH: 'VIVOX_FROM_MISMATCH',
  CHANNEL_FORBIDDEN: 'VIVOX_CHANNEL_FORBIDDEN',
  ACTION_FORBIDDEN: 'VIVOX_ACTION_FORBIDDEN',
  NOT_CONFIGURED: 'VIVOX_NOT_CONFIGURED',
} as const;

/** Redis counter for the `vxi` claim (one unique integer per token). */
export const VIVOX_VXI_KEY = 'vivox:vxi';

export interface VivoxTokenResponse {
  data: { token: string; expires_at: number };
}

const err = (statusCode: number, code: string, message: string) => ({
  statusCode,
  code,
  message,
});

/**
 * Signs Vivox Access Tokens on the server, so the token key never ships in
 * the app (A27 / Security_Pass L1). The key, issuer and domain come from
 * VIVOX_TOKEN_KEY / VIVOX_ISSUER / VIVOX_DOMAIN; until all three are set the
 * endpoint answers 503 VIVOX_NOT_CONFIGURED. The key and the tokens are never
 * logged or returned anywhere else.
 */
@Injectable()
export class VivoxService {
  private readonly logger = new Logger(VivoxService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly users: UserService,
    private readonly redis: RedisService,
  ) {}

  async token(
    userId: string,
    body: VivoxTokenDto,
  ): Promise<VivoxTokenResponse> {
    const issuer = this.config.get<string>('VIVOX_ISSUER')?.trim();
    const domain = this.config.get<string>('VIVOX_DOMAIN')?.trim();
    const key = this.config.get<string>('VIVOX_TOKEN_KEY');
    if (!issuer || !domain || !key) {
      throw new ServiceUnavailableException(
        err(503, VIVOX_ERRORS.NOT_CONFIGURED, 'Vivox is not configured'),
      );
    }

    const action = body.action as VivoxAction;
    if (!VIVOX_ACTIONS.includes(action) || !body.from) {
      throw new BadRequestException(
        err(400, VIVOX_ERRORS.BAD_REQUEST, 'action and from are required'),
      );
    }
    if (!VIVOX_ALLOWED_ACTIONS.includes(action)) {
      throw new ForbiddenException(
        err(403, VIVOX_ERRORS.ACTION_FORBIDDEN, 'Action not allowed'),
      );
    }
    if (action === 'join' && !body.channel) {
      throw new BadRequestException(
        err(400, VIVOX_ERRORS.BAD_REQUEST, 'channel is required for join'),
      );
    }

    // 1. `from` is the caller: our issuer and domain, and the caller's own
    //    10-digit playerId (the client's Vivox PlayerId is USER_ID = playerId;
    //    the access token carries the Mongo _id).
    const fromPlayer = vivoxUserOf(body.from, issuer, domain);
    if (fromPlayer === null) {
      throw new ForbiddenException(
        err(403, VIVOX_ERRORS.FROM_MISMATCH, 'from is not this player'),
      );
    }
    const playerId = await this.users.getPlayerIdByUserId(userId);
    if (!playerId || String(playerId) !== fromPlayer) {
      throw new ForbiddenException(
        err(403, VIVOX_ERRORS.FROM_MISMATCH, 'from is not this player'),
      );
    }

    // 2. `join`: a group channel of ours with a name the game uses.
    let channel: string | undefined;
    if (action === 'join') {
      const c = vivoxChannelOf(body.channel!, issuer, domain);
      const kind = c && c.type === 'g' ? vivoxChannelKind(c.name) : null;
      if (!c || !kind) {
        throw new ForbiddenException(
          err(
            403,
            VIVOX_ERRORS.CHANNEL_FORBIDDEN,
            'This channel is not allowed',
          ),
        );
      }
      // v1 (contract §3.2): match / room membership is not checked yet; the
      // join is logged so a check can be added from real traffic.
      if (kind !== 'global') {
        this.logger.log(`join ${c.name} by player ${playerId}`);
      }
      channel = body.channel;
    }

    const ttl = clampVivoxTtl(body.ttl);
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const vxi = await this.redis.incr(VIVOX_VXI_KEY);
    const token = signVivoxToken(key, {
      iss: issuer,
      exp,
      vxa: action,
      vxi,
      f: body.from,
      ...(channel !== undefined ? { t: channel } : {}),
    });
    return { data: { token, expires_at: exp } };
  }
}
