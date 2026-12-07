import { BadRequestException, Injectable } from '@nestjs/common';
import { GameApiService } from '@/modules/game-api/game-api.service';
import type {
  CreateCrownBatchDto,
  ListPlateAuctionsQueryDto,
  TwoDigitWeekQueryDto,
} from './dto/plate-auction.dto';
import type {
  PlateAuctionRules,
  PlateAuctionSummary,
  TwoDigitWeek,
} from './types/plate-auction.type';

const DEFAULT_LIMIT = 100;
/** A start this far in the past still counts as "now" (clock drift). */
const START_GRACE_MS = 60_000;

/**
 * ADM-14 Plate auctions on DriftGame's plate-auction admin API (M20). The
 * game owns the auctions, the bids, the RG escrow and the Crown grant, so
 * every call forwards with the staff member's own token (Admin, Live Ops);
 * the admin never writes auctions or RG itself (M26 decision 1).
 */
@Injectable()
export class PlateAuctionService {
  constructor(private readonly game: GameApiService) {}

  async findAll(query: ListPlateAuctionsQueryDto, auth: string | undefined) {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const params = new URLSearchParams({ limit: String(limit) });
    if (query.status) params.set('status', query.status);
    const res = await this.game.get<{ data: PlateAuctionSummary[] }>(
      `/plate-auction/admin?${params.toString()}`,
      auth,
    );
    const data = res?.data ?? [];
    return { data, total: data.length, page: 1, limit };
  }

  /** The Crown and 2-digit rules the schedule panel shows (config `plates`). */
  async rules(auth: string | undefined) {
    const res = await this.game.get<{
      data: { active: { version: number; payload: PlateAuctionRules } };
    }>('/config/admin/plates', auth);
    const { crown, two_digit } = res.data.active.payload;
    return { data: { crown, two_digit, version: res.data.active.version } };
  }

  /** Batch summary: 2-digit auctions in the country's week vs the cap (#31). */
  async twoDigitWeek(query: TwoDigitWeekQueryDto, auth: string | undefined) {
    const params = new URLSearchParams({ country: query.country });
    if (query.at) params.set('at', query.at);
    const res = await this.game.get<{ data: TwoDigitWeek }>(
      `/plate-auction/admin/two-digit-week?${params.toString()}`,
      auth,
    );
    return { data: res.data };
  }

  async createBatch(dto: CreateCrownBatchDto, auth: string | undefined) {
    // The game accepts a past `startsAt` and creates a "live" auction whose
    // end has already passed; refuse it here (1 min grace for clock drift).
    if (
      dto.startsAt &&
      Date.parse(dto.startsAt) < Date.now() - START_GRACE_MS
    ) {
      throw new BadRequestException({
        code: 'START_IN_PAST',
        message:
          'startsAt is in the past: pick a later time, or leave it out to open now',
      });
    }
    const res = await this.game.post<{ data: PlateAuctionSummary[] }>(
      '/plate-auction/admin/batch',
      auth,
      dto,
    );
    const n = res?.data?.length ?? 0;
    return {
      message: `${n} plate auction${n === 1 ? '' : 's'} scheduled`,
      data: res?.data ?? [],
    };
  }

  /** Close early: the game settles under its auction lock (winner gets the plate, losers refunded). */
  async close(id: string, auth: string | undefined) {
    const res = await this.game.post<{ data: unknown }>(
      `/plate-auction/admin/${encodeURIComponent(id)}/close`,
      auth,
    );
    return { message: 'Plate auction closed', data: res?.data ?? null };
  }

  /** Cancel: every escrow is refunded in full and the plate goes back to the Crown list. */
  async cancel(id: string, auth: string | undefined) {
    const res = await this.game.post<{ data: unknown }>(
      `/plate-auction/admin/${encodeURIComponent(id)}/cancel`,
      auth,
    );
    return { message: 'Plate auction cancelled', data: res?.data ?? null };
  }
}
