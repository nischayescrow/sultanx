import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { RankSeasonService } from '../season/rank-season.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { AssetDataService, assetRefKey } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { LocalizedText } from '../localization/schema/localizedText.schema';
import { RankedMode } from '../rank-config/types/rank-xp.types';
import { PlayerRankNo } from '../user/schemas/user.schema';
import {
  CREW_MIN_QUALIFIED_MEMBERS,
  seasonLadderRxp,
} from '../crew-season-score/crew-score';
import { ANONYMISED_CAPTAIN_NAME } from '../config/keys/account-privacy.schema';
import { blankArtView, starterArt } from '../config/keys/starter.schema';
import { RemoteConfigService } from '../config/config.service';
import {
  LadderCard,
  LadderPosition,
  LadderSourceRepository,
} from './repositories/ladder-source.repository';
import {
  compareLadder,
  compareStat,
  firstMatch,
  LADDER_MIN_MATCHES,
  LADDER_TOP,
  LADDER_WINDOW,
  matchesSearch,
  PERCENT_MIN_QUALIFIED,
  rankThresholds,
  showsRxp,
  SEASONAL_SNAPSHOT_MS,
  STAT_MIN_MATCHES,
  STAT_SNAPSHOT_MS,
  StatEntry,
  statValues,
  topPercent,
  windowAround,
} from './ladder/ladder-board.rules';
import type {
  LadderBoardId,
  LadderBoardView,
  LadderRowView,
  LadderStatId,
  LadderStatScope,
} from './types/ladder-board.type';
import {
  frameOrStarter,
  photoOrStarter,
} from '@/modules/catalog/starter-identity';

type Placed = {
  userId: string;
  value: number;
  at: number;
  rank: number;
  subTier: number;
};

type Snapshot = {
  builtAt: number;
  order: Placed[];
  index: Map<string, number>;
};

type Season = {
  seasonId: number;
  name: unknown;
  startDate: Date | string;
  endDate: Date | string;
};

export type LadderBoardQuery = {
  board: LadderBoardId;
  stat?: LadderStatId;
  scope?: LadderStatScope;
  search?: string;
};

const MODE_IDENTITY: Record<'duel' | 'elimination', RankedMode> = {
  duel: RankedMode.DRIFT_DUEL,
  elimination: RankedMode.ELIMINATION,
};

/**
 * M14 Leaderboards (PRG-14/15/16/19/20/22): Seasonal and Friends RXP ladder,
 * and the per-mode stat boards. Read-only; snapshots per GDD R19–21.
 */
@Injectable()
export class LadderBoardService {
  private readonly snapshots = new Map<string, Snapshot>();
  private readonly building = new Map<string, Promise<Snapshot>>();

  constructor(
    private readonly sources: LadderSourceRepository,
    /** BF21: season boards follow the rank season (`season_calendar`). */
    private readonly rankSeasons: RankSeasonService,
    private readonly rankConfig: RankConfigService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    private readonly gameModeService: GamemodeService,
    private readonly assets: AssetDataService,
    private readonly gameSettingService: GameSettingService,
    private readonly localizationService: LocalizationService,
    private readonly config: RemoteConfigService,
  ) {}

  /**
   * ADM-50 (M26, view-only): the live board rules and the rank thresholds
   * from the active rank ladder. Nothing here is editable (A4).
   */
  async adminSettings() {
    const ladder = (await this.rankConfig.getActive()).ladder;
    return {
      data: {
        seasonal: {
          min_matches: LADDER_MIN_MATCHES,
          top: LADDER_TOP,
          window: LADDER_WINDOW,
          percent_min_qualified: PERCENT_MIN_QUALIFIED,
          refresh_s: SEASONAL_SNAPSHOT_MS / 1000,
        },
        stats: {
          min_matches: STAT_MIN_MATCHES,
          refresh_s: STAT_SNAPSHOT_MS / 1000,
        },
        crew: { min_members: CREW_MIN_QUALIFIED_MEMBERS },
        // Leaderboards #35: others' RXP is always hidden; no show_others_rxp toggle.
        thresholds: rankThresholds(ladder),
      },
    };
  }

  async getBoard(
    userId: string,
    query: LadderBoardQuery,
  ): Promise<{ data: LadderBoardView }> {
    const [season, lang] = await Promise.all([
      this.rankSeasons.seasonAt(),
      this.gameSettingService.getUserLang(userId),
    ]);
    const view =
      query.board === 'seasonal'
        ? await this.seasonal(userId, season, query.search)
        : query.board === 'friends'
          ? await this.friends(userId, season, query.search)
          : await this.statBoard(
              userId,
              season,
              query.board,
              query.stat ?? 'high_score',
              query.scope ?? 'season',
              query.search,
            );
    view.season = {
      season_id: season.seasonId,
      name: this.seasonName(season.name, lang),
      ends_at: new Date(season.endDate).toISOString(),
    };
    await this.fillTitles(view, lang);
    // Leaderboards #36: an empty photo / photo frame (-1) shows the blank placeholder.
    view.blank_art = blankArtView(await starterArt(this.config));
    return { data: view };
  }

  // ---------------------------------------------------------------- Seasonal

  private async seasonal(
    userId: string,
    season: Season,
    search?: string,
  ): Promise<LadderBoardView> {
    const snap = await this.snapshot(
      `seasonal:${season.seasonId}`,
      SEASONAL_SNAPSHOT_MS,
      () => this.buildSeasonal(season),
    );
    const { since, until } = window(season);
    const ladder = (await this.rankConfig.getActive()).ladder;

    // R19: the own row is live, not the snapshot.
    const [mine] = await this.sources.seasonPositions(season.seasonId, [
      userId,
    ]);
    const matches =
      (await this.sources.rankedMatchCounts(since, until, [userId])).get(
        userId,
      ) ?? 0;
    const selfPlaced: Placed | null =
      mine && matches >= LADDER_MIN_MATCHES
        ? {
            userId,
            value: seasonLadderRxp(mine, ladder),
            at: mine.reachedAt,
            rank: Number(mine.rank),
            subTier: mine.subTier,
          }
        : null;
    const order = withLive(snap.order, userId, selfPlaced, compareLadderPlaced);
    const position = selfPlaced
      ? order.findIndex((p) => p.userId === userId) + 1
      : null;

    const top = order.slice(0, LADDER_TOP);
    const span =
      position && position > LADDER_TOP
        ? windowAround(position, order.length)
        : null;
    const around = span ? order.slice(span.start, span.end) : [];
    const found = search ? await this.findIn(order, search) : null;

    const cards = await this.sources.cards(
      unique([
        userId,
        ...top.map((p) => p.userId),
        ...around.map((p) => p.userId),
        ...(found?.rows.map((p) => p.userId) ?? []),
      ]),
    );
    const row = (p: Placed, pos: number) =>
      this.row(
        cards.get(p.userId),
        p,
        pos,
        userId,
        showsRxp(p.userId, userId) ? p.value : null,
      );
    const indexOf = (id: string) => order.findIndex((p) => p.userId === id) + 1;

    const selfRow = row(selfPlaced ?? placeholder(userId, mine), position ?? 0);
    if (!selfPlaced) {
      selfRow.position = null;
      selfRow.value = mine ? seasonLadderRxp(mine, ladder) : 0;
    }

    return {
      board: 'seasonal',
      stat: null,
      scope: null,
      season: null,
      show_others_value: false,
      qualified: order.length,
      refreshed_at: new Date(snap.builtAt).toISOString(),
      refresh_s: SEASONAL_SNAPSHOT_MS / 1000,
      top: top.map((p, i) => row(p, i + 1)),
      self: {
        ...selfRow,
        top_percent: topPercent(position, order.length),
        matches,
        matches_needed: LADDER_MIN_MATCHES,
      },
      around: around.map((p) => row(p, indexOf(p.userId))),
      has_friends: null,
      search: found
        ? {
            query: search!,
            found: found.hit ? row(found.hit, indexOf(found.hit.userId)) : null,
            rows: found.rows.map((p) => row(p, indexOf(p.userId))),
          }
        : search !== undefined
          ? { query: search, found: null, rows: [] }
          : null,
    };
  }

  private async buildSeasonal(season: Season): Promise<Snapshot> {
    const { since, until } = window(season);
    const [positions, counts, rank] = await Promise.all([
      this.sources.seasonPositions(season.seasonId),
      this.sources.rankedMatchCounts(since, until),
      this.rankConfig.getActive(),
    ]);
    const eligible = positions.filter(
      (p) => (counts.get(p.userId) ?? 0) >= LADDER_MIN_MATCHES,
    );
    const hidden = await this.sources.hiddenUserIds(
      eligible.map((p) => p.userId),
    );
    const order = eligible
      .filter((p) => !hidden.has(p.userId))
      .map((p) => toPlaced(p, seasonLadderRxp(p, rank.ladder)))
      .sort(compareLadderPlaced);
    return indexed(order);
  }

  // ----------------------------------------------------------------- Friends

  private async friends(
    userId: string,
    season: Season,
    search?: string,
  ): Promise<LadderBoardView> {
    const friendIds = await this.friendReqService.getAllFriendIds(userId);
    const ids = unique([userId, ...friendIds]);
    const { since, until } = window(season);
    const [positions, counts, hidden, rank] = await Promise.all([
      this.sources.seasonPositions(season.seasonId, ids),
      this.sources.rankedMatchCounts(since, until, ids),
      this.sources.hiddenUserIds(ids),
      this.rankConfig.getActive(),
    ]);
    const byUser = new Map(positions.map((p) => [p.userId, p]));
    const placed: Placed[] = [];
    const qualifying: Placed[] = [];
    for (const id of ids) {
      if (id !== userId && hidden.has(id)) continue;
      const pos = byUser.get(id);
      const p = pos
        ? toPlaced(pos, seasonLadderRxp(pos, rank.ladder))
        : placeholder(id, undefined);
      if ((counts.get(id) ?? 0) >= LADDER_MIN_MATCHES && pos) placed.push(p);
      else qualifying.push(p);
    }
    placed.sort(compareLadderPlaced);
    qualifying.sort(compareLadderPlaced);

    const cards = await this.sources.cards(ids);
    const placedRows = placed.map((p, i) =>
      this.row(
        cards.get(p.userId),
        p,
        i + 1,
        userId,
        showsRxp(p.userId, userId) ? p.value : null,
      ),
    );
    const qualifyingRows = qualifying.map((p) => {
      const r = this.row(cards.get(p.userId), p, 0, userId, null);
      r.position = null;
      r.qualifying = true;
      r.matches = counts.get(p.userId) ?? 0; // BF70 · TC-283
      return r;
    });
    const all = [...placedRows, ...qualifyingRows];
    const selfRow = all.find((r) => r.is_self)!;
    const matches = counts.get(userId) ?? 0;
    if (selfRow.qualifying) {
      const mine = byUser.get(userId);
      selfRow.value = mine ? seasonLadderRxp(mine, rank.ladder) : 0;
    }

    let found: LadderBoardView['search'] = null;
    if (search !== undefined) {
      const hit =
        all.find((r) => matchesSearch(search, r.name, r.player_id)) ?? null;
      found = { query: search, found: hit, rows: hit ? all : [] };
    }

    return {
      board: 'friends',
      stat: null,
      scope: null,
      season: null,
      show_others_value: false,
      qualified: placed.length,
      refreshed_at: new Date().toISOString(),
      refresh_s: 0,
      top: friendIds.length ? all : [],
      self: {
        ...selfRow,
        top_percent: null,
        matches,
        matches_needed: LADDER_MIN_MATCHES,
      },
      around: [],
      has_friends: friendIds.length > 0,
      search: found,
    };
  }

  // ------------------------------------------------------------- Stat boards

  private async statBoard(
    userId: string,
    season: Season,
    mode: 'duel' | 'elimination',
    stat: LadderStatId,
    scope: LadderStatScope,
    search?: string,
  ): Promise<LadderBoardView> {
    const modeId = (
      await this.gameModeService.getIdsByIdentities([MODE_IDENTITY[mode]])
    ).get(MODE_IDENTITY[mode]);
    const key = `stat:${mode}:${stat}:${scope}:${season.seasonId}`;
    const snap = await this.snapshot(key, STAT_SNAPSHOT_MS, () =>
      this.buildStat(season, modeId ?? '', stat, scope),
    );
    const order = snap.order;
    const index = snap.index.get(userId);
    const position = index != null ? index + 1 : null;
    const top = order.slice(0, LADDER_TOP);
    const span =
      position && position > LADDER_TOP
        ? windowAround(position, order.length)
        : null;
    const around = span ? order.slice(span.start, span.end) : [];
    const found = search ? await this.findIn(order, search) : null;

    const [cards, positions] = await Promise.all([
      this.sources.cards(
        unique([
          userId,
          ...top.map((p) => p.userId),
          ...around.map((p) => p.userId),
          ...(found?.rows.map((p) => p.userId) ?? []),
        ]),
      ),
      this.sources.seasonPositions(season.seasonId, [userId]),
    ]);
    const row = (p: Placed, pos: number) =>
      this.row(cards.get(p.userId), p, pos, userId, p.value);
    const indexOf = (id: string) => (snap.index.get(id) ?? -1) + 1;
    const mineIdx = snap.index.get(userId);
    const selfRow =
      mineIdx != null
        ? row(order[mineIdx], mineIdx + 1)
        : (() => {
            const r = row(placeholder(userId, positions[0]), 0);
            r.position = null;
            r.value = null;
            return r;
          })();

    return {
      board: mode,
      stat,
      scope,
      season: null,
      show_others_value: true,
      qualified: order.length,
      refreshed_at: new Date(snap.builtAt).toISOString(),
      refresh_s: STAT_SNAPSHOT_MS / 1000,
      top: top.map((p, i) => row(p, i + 1)),
      self: {
        ...selfRow,
        top_percent: topPercent(position, order.length),
        matches: mineIdx != null ? STAT_MIN_MATCHES : 0,
        matches_needed: STAT_MIN_MATCHES,
      },
      around: around.map((p) => row(p, indexOf(p.userId))),
      has_friends: null,
      search: found
        ? {
            query: search!,
            found: found.hit ? row(found.hit, indexOf(found.hit.userId)) : null,
            rows: found.rows.map((p) => row(p, indexOf(p.userId))),
          }
        : search !== undefined
          ? { query: search, found: null, rows: [] }
          : null,
    };
  }

  private async buildStat(
    season: Season,
    modeId: string,
    stat: LadderStatId,
    scope: LadderStatScope,
  ): Promise<Snapshot> {
    const { since, until } = window(season);
    const rows =
      scope === 'season'
        ? await this.sources.statRows(modeId, since, until)
        : await this.sources.statRows(modeId);
    const byUser = new Map<string, typeof rows>();
    for (const r of rows) {
      const list = byUser.get(r.userId) ?? [];
      list.push(r);
      byUser.set(r.userId, list);
    }
    const ids = [...byUser.keys()];
    const [hidden, positions] = await Promise.all([
      this.sources.hiddenUserIds(ids),
      this.sources.seasonPositions(season.seasonId, ids),
    ]);
    const posByUser = new Map(positions.map((p) => [p.userId, p]));
    const entries: Placed[] = [];
    for (const [id, list] of byUser) {
      if (hidden.has(id) || list.length < STAT_MIN_MATCHES) continue;
      const v = statValues(list);
      const value =
        stat === 'high_score'
          ? v.high_score
          : stat === 'longest_drift'
            ? v.longest_drift
            : v.win_streak;
      const at =
        stat === 'high_score'
          ? v.high_score_at
          : stat === 'longest_drift'
            ? v.longest_drift_at
            : v.win_streak_at;
      const pos = posByUser.get(id);
      entries.push({
        userId: id,
        value,
        at: at || list[0].createdAt,
        rank: Number(pos?.rank ?? PlayerRankNo.SALIK),
        subTier: pos?.subTier ?? 1,
      });
    }
    entries.sort((a, b) => compareStat(asStat(a), asStat(b)));
    return indexed(entries);
  }

  // ------------------------------------------------------------------ Shared

  private async snapshot(
    key: string,
    maxAgeMs: number,
    build: () => Promise<Snapshot>,
  ): Promise<Snapshot> {
    const hit = this.snapshots.get(key);
    if (hit && Date.now() - hit.builtAt < maxAgeMs) return hit;
    let pending = this.building.get(key);
    if (!pending) {
      pending = build().finally(() => this.building.delete(key));
      this.building.set(key, pending);
    }
    const snap = await pending;
    this.snapshots.set(key, snap);
    return snap;
  }

  /** Drop cached snapshots (tests, admin tools). */
  clearSnapshots(): void {
    this.snapshots.clear();
  }

  /** R8: the first placed Captain matching the text, with 25 above / below. */
  private async findIn(
    order: Placed[],
    text: string,
  ): Promise<{ hit: Placed | null; rows: Placed[] }> {
    if (!text.trim()) return { hit: null, rows: [] };
    const at = await firstMatch(order, (ids) =>
      this.sources.searchUserIds(text, ids),
    );
    if (at < 0) return { hit: null, rows: [] };
    const span = windowAround(at + 1, order.length)!;
    return { hit: order[at], rows: order.slice(span.start, span.end) };
  }

  private row(
    card: LadderCard | undefined,
    p: Placed,
    position: number,
    viewerId: string,
    value: number | null,
  ): LadderRowView {
    const deleted = !card || card.deleted;
    return {
      player_id: card?.playerId ?? '',
      position,
      name: deleted ? ANONYMISED_CAPTAIN_NAME : card.name,
      deleted,
      photo_id: photoOrStarter(card?.photoId),
      photo_frame_id: frameOrStarter(card?.photoFrameId),
      name_frame_id: card?.nameFrameId ?? -1,
      title: card?.titleId != null ? { id: card.titleId, name: '' } : null,
      crew_tag: card?.crewTag ?? null,
      crew_emblem_id: card?.crewEmblemId ?? null,
      rank_id: p.rank,
      sub_tier: p.subTier,
      value,
      is_self: p.userId === viewerId,
      qualifying: false,
      live_status: card?.liveStatus ?? 0,
    };
  }

  /** Title names for every row with an equipped Player Title (one asset read). */
  private async fillTitles(
    view: LadderBoardView,
    lang: unknown,
  ): Promise<void> {
    const rows: LadderRowView[] = [
      ...view.top,
      view.self,
      ...view.around,
      ...(view.search?.rows ?? []),
      ...(view.search?.found ? [view.search.found] : []),
    ];
    const ids = unique(
      rows.filter((r) => r.title).map((r) => String(r.title!.id)),
    );
    if (ids.length === 0) return;
    const docs = await this.assets
      .fetchAssets(
        ids.map((id) => ({
          assetType: AssetType.PLAYER_TITLE,
          assetId: Number(id),
        })),
        lang as Parameters<AssetDataService['fetchAssets']>[1],
      )
      .catch(() => new Map());
    for (const r of rows) {
      if (!r.title) continue;
      const doc = docs.get(assetRefKey(AssetType.PLAYER_TITLE, r.title.id)) as
        { assetName?: unknown } | undefined;
      r.title.name = typeof doc?.assetName === 'string' ? doc.assetName : '';
    }
  }

  private seasonName(name: unknown, lang: unknown): string {
    if (name && typeof name === 'object') {
      return (
        this.localizationService.translate(
          name as LocalizedText,
          lang as Parameters<LocalizationService['translate']>[1],
        ) ||
        (name as LocalizedText).en ||
        ''
      );
    }
    return typeof name === 'string' || typeof name === 'number'
      ? String(name)
      : '';
  }
}

function window(season: Season): { since: Date; until: Date } {
  const since = new Date(season.startDate);
  const until = new Date(
    Math.min(Date.now() + 1, new Date(season.endDate).getTime()),
  );
  return { since, until };
}

function toPlaced(p: LadderPosition, rxp: number): Placed {
  return {
    userId: p.userId,
    value: rxp,
    at: p.reachedAt,
    rank: Number(p.rank),
    subTier: p.subTier,
  };
}

function placeholder(userId: string, p: LadderPosition | undefined): Placed {
  return {
    userId,
    value: 0,
    at: Number.MAX_SAFE_INTEGER,
    rank: Number(p?.rank ?? PlayerRankNo.SALIK),
    subTier: p?.subTier ?? 1,
  };
}

function compareLadderPlaced(a: Placed, b: Placed): number {
  return compareLadder(
    { userId: a.userId, rxp: a.value, reachedAt: a.at },
    { userId: b.userId, rxp: b.value, reachedAt: b.at },
  );
}

function asStat(p: Placed): StatEntry {
  return { userId: p.userId, value: p.value, at: p.at };
}

/** The snapshot order with the viewer's live entry in its live place. */
function withLive(
  order: Placed[],
  userId: string,
  live: Placed | null,
  compare: (a: Placed, b: Placed) => number,
): Placed[] {
  const rest = order.filter((p) => p.userId !== userId);
  if (!live) return rest;
  let at = rest.findIndex((p) => compare(live, p) < 0);
  if (at < 0) at = rest.length;
  return [...rest.slice(0, at), live, ...rest.slice(at)];
}

function indexed(order: Placed[]): Snapshot {
  return {
    builtAt: Date.now(),
    order,
    index: new Map(order.map((p, i) => [p.userId, i])),
  };
}

function unique(ids: string[]): string[] {
  return [...new Set(ids.filter(Boolean))];
}
