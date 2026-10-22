import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import { UserService } from '@/modules/user/user.service';
import {
  AntiCheatFlagFilter,
  AntiCheatFlagRepository,
} from './repositories/anti-cheat-flag.repository';
import {
  AntiCheatFlagStatus,
  AntiCheatLevel,
} from './schemas/anti-cheat-flag.schema';

const isOneOf = <T extends string>(values: T[], value?: string): value is T =>
  !!value && (values as string[]).includes(value);

@Injectable()
export class AntiCheatService {
  constructor(
    private readonly repo: AntiCheatFlagRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async search(filter: AntiCheatFlagFilter, limit = 10, page = 0) {
    const safeLimit = Number(limit) > 0 ? Math.min(Number(limit), 100) : 10;
    const safePage = Number(page) >= 0 ? Number(page) : 0;
    const clean: AntiCheatFlagFilter = {
      status: isOneOf(Object.values(AntiCheatFlagStatus), filter.status)
        ? filter.status
        : undefined,
      level: isOneOf(Object.values(AntiCheatLevel), filter.level)
        ? filter.level
        : undefined,
      userId: isValidObjectId(filter.userId) ? filter.userId : undefined,
      matchId: isValidObjectId(filter.matchId) ? filter.matchId : undefined,
    };
    const result = await this.repo.search(clean, safeLimit, safePage);
    const ids = [...new Set(result.data.map((row) => String(row.userId)))];
    const briefs = ids.length ? await this.userService.findBriefByIds(ids) : [];
    const players = new Map(briefs.map((b) => [b.id, b]));
    return {
      data: result.data.map((row) => {
        const player = players.get(String(row.userId));
        return {
          id: String(row._id),
          matchId: String(row.matchId),
          userId: String(row.userId),
          playerId: player?.playerId ?? null,
          playerName: player
            ? [player.firstName, player.lastName].filter(Boolean).join(' ')
            : null,
          slot: row.slot,
          mode: row.mode,
          level: row.level,
          status: row.status,
          reasons: row.reasons,
          findings: row.findings,
          physicsV: row.physicsV,
          createdAt: row.createdAt ?? null,
        };
      }),
      total: result.total,
      page: safePage,
      limit: safeLimit,
    };
  }

  /** Open flags per level, for the dashboard. */
  async openCounts() {
    const rows = await this.repo.countOpenByLevel();
    return { data: Object.fromEntries(rows.map((row) => [row._id, row.n])) };
  }
}
