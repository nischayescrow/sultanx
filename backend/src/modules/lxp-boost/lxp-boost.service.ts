import { BadRequestException, Injectable } from '@nestjs/common';
import type { MongoEntity } from '@/types/common.type';
import { LxpBoostRepository } from './repositories/lxp-boost.repository';
import type { LxpBoost } from './schemas/lxp-boost.schema';
import type {
  LxpBoostGrantParams,
  LxpBoostView,
} from './types/lxp-boost.types';

const MAX_MULTIPLIER = 10;

/**
 * Timed LXP boosts (P5.2.5, DR R6, H-#15). A boost multiplies LXP only; the
 * timer starts on grant; when several run at once only the highest applies.
 *
 * Callers that grant LXP read `multiplierFor` and pass it to
 * `WalletService.grant({ multiplier })`. The match and Training LXP grants
 * are not wired yet (gameplay paused).
 */
@Injectable()
export class LxpBoostService {
  constructor(private readonly repo: LxpBoostRepository) {}

  /** Starts a boost; idempotent by `sourceRef` (a replay returns the first boost). */
  async grant(params: LxpBoostGrantParams): Promise<LxpBoostView> {
    if (
      !Number.isFinite(params.multiplier) ||
      params.multiplier <= 1 ||
      params.multiplier > MAX_MULTIPLIER
    ) {
      throw new BadRequestException('LXP boost multiplier must be >1 and ≤10!');
    }
    if (!Number.isInteger(params.durationS) || params.durationS <= 0) {
      throw new BadRequestException('LXP boost duration must be > 0 s!');
    }
    const row = await this.repo.insertOnce({
      userId: params.userId,
      source: params.source,
      sourceRef: params.sourceRef,
      multiplier: params.multiplier,
      startsAt: params.startsAt,
      endsAt: new Date(params.startsAt.getTime() + params.durationS * 1000),
    });
    if (String(row.userId) !== params.userId) {
      throw new BadRequestException('LXP boost ref belongs to another user!');
    }
    return toView(row);
  }

  /** The boost that applies at `at` (highest multiplier), or null. */
  async active(userId: string, at: Date): Promise<LxpBoostView | null> {
    const [top] = await this.repo.findActive(userId, at);
    return top ? toView(top) : null;
  }

  /** Multiplier for an LXP grant at `at`: the highest active boost, else 1. */
  async multiplierFor(userId: string, at: Date): Promise<number> {
    return (await this.active(userId, at))?.multiplier ?? 1;
  }

  async findBySourceRef(sourceRef: string): Promise<LxpBoostView | null> {
    const row = await this.repo.findBySourceRef(sourceRef);
    return row ? toView(row) : null;
  }

  /** Account purge. */
  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.repo.deleteByUserId(userId);
    return { status: true };
  }
}

function toView(row: MongoEntity<LxpBoost>): LxpBoostView {
  return {
    id: String(row._id),
    source: row.source,
    multiplier: row.multiplier,
    starts_at: new Date(row.startsAt).toISOString(),
    ends_at: new Date(row.endsAt).toISOString(),
  };
}
