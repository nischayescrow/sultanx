import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AdminOnly,
  RequirePermission,
} from '@/common/access/access.decorators';
import { GameApiService } from '@/modules/game-api/game-api.service';

type Payload = Record<string, unknown>;

const BASE = '/anti-cheat/admin';
const FLAG_FILTERS = [
  'status',
  'level',
  'player_id',
  'match_id',
  'page',
  'limit',
];
/** What each decision sends on (the game validates every field). */
const DECISION_FIELDS = ['reason'];
const SUSPEND_FIELDS = ['reason', 'permanent', 'duration_days', 'note'];

/**
 * BF34a #12 (ADM-19a queue, ADM-19b flag case): DriftGame's
 * `anti-cheat/admin` routes with the staff member's own token. Reads: the
 * game allows Support and Admin. Decisions (No action / Void the match /
 * Suspend / Reclaim): Admin only; the game writes the audit row with the
 * reason. The reviewer never sets confidence: layer, confidence and default
 * action come from the `anti_cheat_layers` config key, read-only.
 */
@RequirePermission('players', 'read')
@Controller('admin/anti-cheat')
export class AntiCheatController {
  constructor(private readonly game: GameApiService) {}

  /** Per-layer defaults ("Default (config)"), read-only. */
  @Get('layers')
  layers(@Req() req: Request) {
    return this.game.get(`${BASE}/layers`, req.headers.authorization);
  }

  /** ADM-19a tiles: open, and voided / suspended in the last `days`. */
  @Get('counts')
  counts(@Req() req: Request, @Query() query: Payload) {
    return this.game.get(
      `${BASE}/counts${queryOf(query, ['days'])}`,
      req.headers.authorization,
    );
  }

  /** ADM-19a queue. */
  @Get('flags')
  flags(@Req() req: Request, @Query() query: Payload) {
    return this.game.get(
      `${BASE}/flags${queryOf(query, FLAG_FILTERS)}`,
      req.headers.authorization,
    );
  }

  /** ADM-19b flag case: findings by layer, settlement, earlier flags. */
  @Get('flags/:flagId')
  flag(@Req() req: Request, @Param('flagId') flagId: string) {
    return this.game.get(
      `${BASE}/flags/${encodeURIComponent(flagId)}`,
      req.headers.authorization,
    );
  }

  /** No action: the result stands. */
  @AdminOnly()
  @Post('flags/:flagId/release')
  @HttpCode(HttpStatus.OK)
  release(
    @Req() req: Request,
    @Param('flagId') flagId: string,
    @Body() body: Payload,
  ) {
    return this.decide(req, flagId, 'release', pick(body, DECISION_FIELDS));
  }

  /**
   * Void the match: no EXP, RXP or RC; what it already paid goes back (BF69: RC,
   * LXP, RXP, EXP). The game can answer 503 `REVERSAL_INCOMPLETE` (saved, one
   * part missing); status and body are passed on as they are.
   */
  @AdminOnly()
  @Post('flags/:flagId/void')
  @HttpCode(HttpStatus.OK)
  void(
    @Req() req: Request,
    @Param('flagId') flagId: string,
    @Body() body: Payload,
  ) {
    return this.decide(req, flagId, 'void', pick(body, DECISION_FIELDS));
  }

  /** Suspend: void + suspension for cheating + Ban Appeal. */
  @AdminOnly()
  @Post('flags/:flagId/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Req() req: Request,
    @Param('flagId') flagId: string,
    @Body() body: Payload,
  ) {
    return this.decide(req, flagId, 'suspend', pick(body, SUSPEND_FIELDS));
  }

  /**
   * Reclaim: take back what the match paid (BF69: RC, LXP, RXP, EXP); on a
   * decided flag it retries what was spent or failed last time. Same 503
   * `REVERSAL_INCOMPLETE` answer as Void and Suspend.
   */
  @AdminOnly()
  @Post('flags/:flagId/reclaim')
  @HttpCode(HttpStatus.OK)
  reclaim(
    @Req() req: Request,
    @Param('flagId') flagId: string,
    @Body() body: Payload,
  ) {
    return this.decide(req, flagId, 'reclaim', pick(body, DECISION_FIELDS));
  }

  private decide(
    req: Request,
    flagId: string,
    action: 'release' | 'void' | 'suspend' | 'reclaim',
    body: Payload,
  ) {
    return this.game.post(
      `${BASE}/flags/${encodeURIComponent(flagId)}/${action}`,
      req.headers.authorization,
      body,
    );
  }
}

function pick(body: Payload | undefined, keys: string[]): Payload {
  const out: Payload = {};
  for (const key of keys) {
    if (body && body[key] !== undefined) out[key] = body[key];
  }
  return out;
}

function queryOf(query: Payload | undefined, keys: string[]): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const key of keys) {
    const v = query[key];
    if (typeof v === 'string' || typeof v === 'number')
      if (v !== '') params.append(key, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}
