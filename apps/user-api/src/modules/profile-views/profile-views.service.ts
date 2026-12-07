import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { effectiveViewerListDefault } from '@/modules/config/keys/account-privacy.schema';
import { FriendCardService } from '@/modules/friend-req/friend-card.service';
import type { FriendCard } from '@/modules/friend-req/types/friends.types';
import { PlayerBlockService } from '@/modules/player-block/player-block.service';
import { effectiveViewerListFlag } from '@/modules/settings/types/settings.types';
import { ProfileViewsRepository } from './profile-views.repository';
import {
  aggregate,
  insightsState,
  MAX_ROWS,
  membershipSince,
  totalsOf,
  type InsightsState,
  type ViewKind,
  type ViewTotals,
  WINDOW_DAYS,
  windowStart,
} from './profile-views.rules';

export interface ViewerRow {
  player: FriendCard;
  profile_views: number;
  garage_views: number;
  /** Board "n×" (TODO(BF24 Q-Ashish-1)). */
  views: number;
  what: 'profile' | 'garage' | 'both';
  last_at: string;
}

/** `GET /insights/viewers` (SOC-05a / b / c). */
export interface InsightsView {
  state: InsightsState;
  window_days: number;
  /** Start of the shown window (30 days back, or the membership start). */
  since: string | null;
  totals: ViewTotals | null;
  viewers: ViewerRow[];
}

/**
 * BF24 · Profile insights (SOC-05; Player Profile #15–18, Legal #7, Settings
 * #6). The client reports a view when a Captain opens another Captain's full
 * Profile Card or its Garage tab; the owner, while a VIP member, reads who
 * viewed them in the last 30 days. Server state only.
 */
@Injectable()
export class ProfileViewsService {
  constructor(
    private readonly repo: ProfileViewsRepository,
    private readonly clock: ClockService,
    private readonly config: RemoteConfigService,
    @Inject(forwardRef(() => FriendCardService))
    private readonly cards: FriendCardService,
    private readonly blocks: PlayerBlockService,
  ) {}

  /**
   * A view of `playerId` by `viewerId`. Logged only when the owner is a VIP
   * member (#16: nothing to show otherwise, so nothing is kept) and the viewer
   * appears in lists (#17). The answer never says which, so a viewer can't
   * probe another Captain's membership or settings.
   */
  async record(
    viewerId: string,
    playerId: string,
    kind: ViewKind,
  ): Promise<void> {
    const owner = await this.repo.captainByPlayerId(playerId);
    if (!owner || owner.userId === viewerId) return;
    const now = this.clock.now();
    const [terms, appears] = await Promise.all([
      this.repo.vipTerms(owner.userId),
      this.appearing([viewerId]),
    ]);
    if (!membershipSince(terms, now) || !appears.has(viewerId)) return;
    await this.repo.record(
      owner.userId,
      viewerId,
      this.clock.dayKey(now),
      kind,
      now,
    );
  }

  /** SOC-05 for the owner (owner only: always the caller's own list). */
  async viewers(ownerId: string): Promise<InsightsView> {
    const now = this.clock.now();
    const terms = await this.repo.vipTerms(ownerId);
    const since = membershipSince(terms, now);
    if (!since) {
      // #18: lapsed, so the list from that membership is gone.
      await this.repo.deleteOwnerRows(ownerId);
      return {
        state: insightsState(false, terms.length > 0),
        window_days: WINDOW_DAYS,
        since: null,
        totals: null,
        viewers: [],
      };
    }
    const from = windowStart(now, since);
    // Rows from an earlier membership (no visit while lapsed) go now.
    await this.repo.deleteOwnerRows(ownerId, since);
    const days = await this.repo.listForOwner(ownerId, from);
    const ids = [...new Set(days.map((d) => d.viewerId))];
    const [appears, blocked] = await Promise.all([
      this.appearing(ids),
      this.blocks.listBlocked(ownerId),
    ]);
    // TODO(BF24 Q-Ashish-4): viewers the owner blocked are left out.
    const hidden = new Set(blocked);
    const rows = aggregate(
      days,
      from,
      (id) => appears.has(id) && !hidden.has(id),
    );
    const shown = rows.slice(0, MAX_ROWS);
    const cards = await this.cards.cards(
      ownerId,
      shown.map((r) => r.viewerId),
    );
    const viewers: ViewerRow[] = [];
    for (const r of shown) {
      const c = cards.get(r.viewerId);
      if (!c) continue; // deleted or hidden account
      viewers.push({
        player: c.card,
        profile_views: r.profileViews,
        garage_views: r.garageViews,
        views: r.views,
        what: r.what,
        last_at: r.lastAt.toISOString(),
      });
    }
    return {
      state: 'member',
      window_days: WINDOW_DAYS,
      since: from.toISOString(),
      totals: totalsOf(rows),
      viewers,
    };
  }

  deleteByUserId(userId: string): Promise<void> {
    return this.repo.deleteByUserId(userId);
  }

  /** Viewers who appear in lists: own SET-12 pick, else the market default. */
  private async appearing(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const [privacy, picks, countries] = await Promise.all([
      this.config.get('account_privacy'),
      this.repo.viewerListPicks(userIds),
      this.repo.storeCountries(userIds),
    ]);
    const out = new Set<string>();
    for (const id of userIds) {
      const flag = effectiveViewerListFlag(
        picks.get(id),
        effectiveViewerListDefault(privacy, countries.get(id)),
      );
      if (flag.value) out.add(id);
    }
    return out;
  }
}
