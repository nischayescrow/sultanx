import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { GameApiService } from '@/modules/game-api/game-api.service';
import { UserService } from '@/modules/user/user.service';
import type {
  ConfigKeySummary,
  ConfigVersionView,
  AchievementStats,
  DailyRewardWeekRow,
  GameClientConfig,
  CatalogItemView,
  AbExposureReport,
  StoreDealCheck,
  StoreDealsOverview,
  StoreRetro,
  AdminOverview,
  LeaderboardSettings,
  LiveCounts,
  LobbyBackgroundsView,
} from './types/game-config.types';
import { assertRankStartFixed } from './rank-soft-reset';

const HISTORY_LIMIT = 50;
/** ADM-12 check query fields forwarded to the game. */
const DEAL_CHECK_FIELDS = [
  'item',
  'instrument',
  'pct',
  'day',
  'startsAt',
  'endsAt',
  'sale',
  'others',
] as const;

/** Admin action → DriftGame app-status admin route. */
const APP_STATUS_ACTIONS = {
  schedule: { method: 'POST', path: '/config/admin/maintenance/schedule' },
  cancel: { method: 'DELETE', path: '/config/admin/maintenance/schedule' },
  emergency: { method: 'POST', path: '/config/admin/maintenance/emergency' },
  end: { method: 'POST', path: '/config/admin/maintenance/end' },
  versionPolicy: { method: 'PATCH', path: '/config/admin/version-policy' },
  release: { method: 'POST', path: '/config/admin/version-policy/releases' },
} as const;

export type AppStatusAction = keyof typeof APP_STATUS_ACTIONS;

/** The caller's Bearer token and why they made the change. */
export interface StaffCall {
  authorization: string | undefined;
  reason?: string | null;
}

/**
 * Admin side of DriftGame's versioned remote config. Every read and write
 * goes through the game's config admin API (T35, `config/admin/:key`), which
 * validates, checks the key's editors and LEAD approval, audits, publishes
 * `config:changed`, bumps the client ETag and pushes maintenance/version
 * changes to players. Nothing here touches `config_entries` directly.
 */

/** DriftGame `prosperity.service.ts` FIRST_CHANGE_SEASON (change both together). */
const FIRST_CHANGE_SEASON = 2;
@Injectable()
export class GameConfigService {
  constructor(
    private readonly game: GameApiService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /** Every key with its active version and who may edit it. */
  async listKeys(call: StaffCall) {
    const keys = await this.summaries(call);
    return { data: keys.map((k) => this.toSummary(k)) };
  }

  /** Active payload plus version history (newest first). */
  async getKey(key: string, call: StaffCall) {
    const path = `/config/admin/${encodeURIComponent(key)}`;
    const [summaries, detail, history] = await Promise.all([
      this.summaries(call),
      this.game.get<{
        data: { active: ConfigVersionView; drafts: ConfigVersionView[] };
      }>(path, call.authorization),
      this.game.get<{ data: ConfigVersionView[]; total: number }>(
        `${path}/history?limit=${HISTORY_LIMIT}`,
        call.authorization,
      ),
    ]);
    const summary = summaries.find((k) => k.key === key);
    const active = detail.data.active;
    return {
      data: {
        ...this.toSummary(summary!),
        active: { key, version: active.version, payload: active.payload },
        versions: await this.toHistory(history.data),
      },
    };
  }

  async getVersion(key: string, version: number, call: StaffCall) {
    const res = await this.game.get<{ data: ConfigVersionView }>(
      `/config/admin/${encodeURIComponent(key)}/versions/${version}`,
      call.authorization,
    );
    const [row] = await this.toHistory([res.data]);
    return { data: { ...row, payload: res.data.payload } };
  }

  /** Schema and rule check only; the game writes nothing. */
  async validate(key: string, payload: unknown, call: StaffCall) {
    assertRankStartFixed(key, payload);
    return this.game.post<{ data: unknown }>(
      `/config/admin/${encodeURIComponent(key)}/validate`,
      call.authorization,
      { payload },
    );
  }

  /** Stores a new draft version (not live until activated). */
  async createDraft(
    key: string,
    payload: unknown,
    call: StaffCall,
    baseVersion?: number,
  ) {
    // TC-866: admin edits only the rank carry %, never the start position.
    assertRankStartFixed(key, payload);
    const res = await this.game.post<{ data: ConfigVersionView }>(
      `/config/admin/${encodeURIComponent(key)}/drafts`,
      call.authorization,
      { payload, ...reasonOf(call), ...baseOf(baseVersion) },
    );
    return {
      message: `Draft v${res.data.version} saved for ${key}`,
      data: {
        key,
        version: res.data.version,
        payload: res.data.payload,
        approvalRequired: res.data.approval_required,
      },
    };
  }

  /** LEAD (or ADMIN) sign-off on a version (admin decisions 2026-10-22). */
  async approve(key: string, version: number, call: StaffCall) {
    await this.game.post(
      `/config/admin/${encodeURIComponent(key)}/versions/${version}/approve`,
      call.authorization,
      reasonOf(call),
    );
    return { message: `${key} v${version} approved` };
  }

  /** Makes a draft live, or an older retired version (rollback). */
  async activate(
    key: string,
    version: number,
    call: StaffCall,
    baseVersion?: number,
  ) {
    const path = `/config/admin/${encodeURIComponent(key)}`;
    const current = await this.game.get<{ data: ConfigVersionView }>(
      `${path}/versions/${version}`,
      call.authorization,
    );
    if (current.data.status === 'active') {
      return { message: `${key} v${version} is already live` };
    }
    // An older draft or a rollback target must keep the GDD start positions too.
    assertRankStartFixed(key, current.data.payload);
    if (current.data.status === 'retired') {
      await this.game.post(`${path}/rollback`, call.authorization, {
        version,
        ...reasonOf(call),
        ...baseOf(baseVersion),
      });
    } else {
      await this.game.post(
        `${path}/versions/${version}/activate`,
        call.authorization,
        { ...reasonOf(call), ...baseOf(baseVersion) },
      );
    }
    return { message: `${key} v${version} is live` };
  }

  /**
   * ADM-40: DriftGame's item master (`GET /catalog`, read only, hidden items
   * included) so the pass editor can show names and rarity and check tiers.
   */
  catalogItems(call: StaffCall) {
    return this.game.get<{ data: CatalogItemView[] }>(
      '/catalog?includeHidden=true',
      call.authorization,
    );
  }

  /**
   * ADM-08/09: DriftGame's maintenance and version routes (MV-R14). They
   * keep the window ids and push `maintenance:status` / `config:changed` to
   * players; the body goes through as is and DriftGame validates it.
   */
  async appStatus(call: StaffCall) {
    const res = await this.game.get<{
      data?: {
        maintenance?: {
          payload?: {
            emergency?: Record<string, unknown> & {
              started_by?: string | null;
            };
          };
        };
      };
    }>('/config/admin/app-status', call.authorization);
    // ADM-08b "Now": who started the emergency, by name.
    const emergency = res.data?.maintenance?.payload?.emergency;
    if (emergency?.started_by) {
      const names = await this.staffNames([emergency.started_by]);
      emergency.started_by_name = names.get(emergency.started_by) ?? 'Unknown';
    }
    return res;
  }

  /** Staff id → "First Last" (else the player id), for game rows that hold ids. */
  async staffNames(ids: (string | null | undefined)[]) {
    const unique = [...new Set(ids)].filter((id): id is string => !!id);
    const briefs = unique.length
      ? await this.userService.findBriefByIds(unique)
      : [];
    return new Map(
      briefs.map((b) => [
        b.id,
        [b.firstName, b.lastName].filter(Boolean).join(' ') || b.playerId,
      ]),
    );
  }

  appStatusAction(
    action: AppStatusAction,
    body: Record<string, unknown>,
    call: StaffCall,
  ) {
    const { method, path } = APP_STATUS_ACTIONS[action];
    if (method === 'PATCH') {
      return this.game.patch(path, call.authorization, body);
    }
    if (method === 'DELETE') {
      return this.game.delete(path, call.authorization, body);
    }
    return this.game.post(path, call.authorization, body);
  }

  /**
   * ADM-44: the weeks from the current one (server clock) and where their
   * Day 3/5/7 items come from (Launch week, live-ops week or none = warning).
   */
  async dailyRewardWeeks(count: number, call: StaffCall) {
    return this.game.get<{ data: DailyRewardWeekRow[] }>(
      `/reward/admin/weeks?count=${count}`,
      call.authorization,
    );
  }

  /** ADM-46 live panel + checks (game `/reward-grant/admin/achievement-stats`). */
  async achievementStats(call: StaffCall) {
    return this.game.get<{ data: AchievementStats }>(
      '/reward-grant/admin/achievement-stats',
      call.authorization,
    );
  }

  /** ADM-33 / 35 exposures + SRM per experiment (game `/analytics/admin/ab-exposures`). */
  async abExposures(call: StaffCall) {
    return this.game.get<{ data: AbExposureReport }>(
      '/analytics/admin/ab-exposures',
      call.authorization,
    );
  }

  /** ADM-12 live deals + KPI tiles (game `/store/admin/deals`). */
  /**
   * ADM-51 (BF42): backgrounds in the build, what the Lobby shows now and the
   * next schedule (game `/config/admin/lobby-backgrounds`). Edits use the
   * generic `lobby_background` key routes.
   */
  async lobbyBackgrounds(call: StaffCall) {
    return this.game.get<{ data: LobbyBackgroundsView }>(
      '/config/admin/lobby-backgrounds',
      call.authorization,
    );
  }

  async storeDeals(call: StaffCall) {
    return this.game.get<{ data: StoreDealsOverview }>(
      '/store/admin/deals',
      call.authorization,
    );
  }

  /**
   * ADM-12 Checks (game `/store/admin/deal-check`). Only the known query
   * fields are forwarded; the game validates them.
   */
  async storeDealCheck(
    query: Record<string, string | undefined>,
    call: StaffCall,
  ) {
    const qs = new URLSearchParams();
    for (const k of DEAL_CHECK_FIELDS) {
      const v = query[k];
      if (typeof v === 'string' && v !== '') qs.set(k, v);
    }
    return this.game.get<{ data: StoreDealCheck }>(
      `/store/admin/deal-check?${qs.toString()}`,
      call.authorization,
    );
  }

  /** ADM-02 Overview: live KPIs + decision queue counts (any staff role). */
  async overview(call: StaffCall) {
    return this.game.get<{ data: AdminOverview }>(
      '/admin/overview',
      call.authorization,
    );
  }

  /** ADM-03c / ADM-08b live counts (game `/admin/overview/live`, 15 s snapshot). */
  async liveCounts(call: StaffCall) {
    return this.game.get<{ data: LiveCounts }>(
      '/admin/overview/live',
      call.authorization,
    );
  }

  /** ADM-50 Leaderboard settings, view-only (game `/leaderboard/admin/settings`). */
  async leaderboardSettings(call: StaffCall) {
    return this.game.get<{ data: LeaderboardSettings }>(
      '/leaderboard/admin/settings',
      call.authorization,
    );
  }

  /** ADM-13 Friday retro (game `/store/admin/retro`). */
  async storeRetro(call: StaffCall) {
    return this.game.get<{ data: StoreRetro }>(
      '/store/admin/retro',
      call.authorization,
    );
  }

  /** ADM-13: rest approved candidates (game `/store/admin/archive`); the reason goes to the admin audit log. */
  async storeRest(items: string[], call: StaffCall) {
    return this.game.post<{ data: { rested: number } }>(
      '/store/admin/archive',
      call.authorization,
      { items },
    );
  }

  /** The admin server's current time as ISO. */
  now(): string {
    return new Date().toISOString();
  }

  /** Start of the next season (game `/config/client`), for the Prosperity editor. */
  async prosperityNextStart(): Promise<string | null> {
    const res = await this.game.get<{ data: GameClientConfig }>(
      '/config/client',
      undefined,
    );
    const { current_season_id: current, list } = res.data.seasons;
    // BF34b NEW-1: the first window is Season 2 (1 Feb 2027), as the game's
    // ProsperityService (FIRST_CHANGE_SEASON) applies it.
    const next = Math.max(current + 1, FIRST_CHANGE_SEASON);
    return list.find((s) => s.id === next)?.starts_at ?? null;
  }

  private async summaries(call: StaffCall): Promise<ConfigKeySummary[]> {
    return (
      await this.game.get<{ data: ConfigKeySummary[] }>(
        '/config/admin',
        call.authorization,
      )
    ).data;
  }

  private toSummary(k: ConfigKeySummary) {
    return {
      key: k.key,
      description: k.description,
      editors: k.editors,
      readOnly: false,
      approvalRules: k.approval_rules,
      activeVersion: k.active_version,
      drafts: k.drafts,
    };
  }

  /** Game version rows in the admin's shape, with staff names for the ids. */
  private async toHistory(rows: ConfigVersionView[]) {
    const ids = [
      ...new Set(
        rows.flatMap((r) => [r.created_by, r.activated_by, r.approved_by]),
      ),
    ].filter((id): id is string => !!id);
    const briefs = ids.length ? await this.userService.findBriefByIds(ids) : [];
    const names = new Map(
      briefs.map((b) => [
        b.id,
        [b.firstName, b.lastName].filter(Boolean).join(' ') || b.playerId,
      ]),
    );
    const nameOf = (id: string | null) =>
      id ? (names.get(id) ?? 'Unknown') : null;
    return rows.map((row) => ({
      version: row.version,
      status: row.status,
      reason: row.reason,
      createdBy: nameOf(row.created_by),
      /** BF61 (Lobby Config #11): the drafter's id, so the admin can say why Approve is off. */
      createdById: row.created_by,
      createdAt: row.created_at,
      activatedBy: nameOf(row.activated_by),
      activatedAt: row.activated_at,
      retiredAt: row.retired_at,
      approvedBy: nameOf(row.approved_by),
      approvedAt: row.approved_at,
      approvalReason: row.approval_reason,
      baseVersion: row.base_version ?? null,
      approvalRequired: row.approval_required,
    }));
  }
}

/** BF68 B2: sent only when the editor gave one (DriftGame does not check a call without it). */
function baseOf(baseVersion?: number): { base_version?: number } {
  return baseVersion === undefined ? {} : { base_version: baseVersion };
}

function reasonOf(call: StaffCall): { reason?: string } {
  return call.reason ? { reason: call.reason } : {};
}
