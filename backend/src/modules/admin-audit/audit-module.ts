/**
 * ADM-39 audit `module` = the admin menu area of the page the change was made
 * on (Maulik §103 #2): the areas in the admin's `lib/access/permissions.ts`
 * (`AdminArea`) less dashboard / staff / testAccounts. Set on every row when
 * it is written (`AdminAuditRepository.insert`); rows written before are
 * mapped the same way when read (no backfill).
 *
 * ONE table: `config:<key>` targets map by key, other targets by prefix,
 * else the route. Unit test: every config key and every audited admin route
 * has a module. The admin BFF keeps a copy for its own routes and old rows;
 * change both together.
 */
export const AUDIT_MODULES = [
  'liveops',
  'design',
  'progression',
  'catalog',
  'store',
  'players',
  'social',
  'notifications',
  'audit',
] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];

/**
 * Maulik §106 (Ashish §66): Support's "Captain's history" lists only the
 * moderation rows about one Captain: target `player:<Player ID>` in these
 * modules, and (Customer Support #22, Maulik §114 #2) only the decision
 * types in `CAPTAIN_HISTORY_ROUTES`. One place to change.
 */
export const CAPTAIN_HISTORY_MODULES: readonly AuditModule[] = [
  'players',
  'social',
];

/**
 * Customer Support #22 (GDD 2026-12-02, Maulik §117): the Captain's history
 * rows are reports, name removals, suspensions, appeal decisions, anti-cheat
 * actions (suspension, release of a held match, match void, reward reclaim,
 * with match ID / amount) and Block / Unblock (plus Inbox notices). Support sees
 * only these; never config, price, staff or kill-switch rows (those stay in
 * the full ADM-39 for roles with audit read).
 */
export const CAPTAIN_HISTORY_DECISIONS = [
  'report_dismissed',
  'name_removed',
  'suspended',
  'appeal_decided',
  'anti_cheat_suspended',
  'anti_cheat_released',
  'anti_cheat_voided',
  'anti_cheat_reclaimed',
  'blocked',
  'unblocked',
] as const;
export type CaptainHistoryDecision = (typeof CAPTAIN_HISTORY_DECISIONS)[number];

/**
 * The admin route of each decision (path after the leading `/`, `api/vN/`
 * dropped). A `player:<id>` row from any other route (a Rename Card grant,
 * a QA or inventory change, …) is not shown in the history. This list is
 * the only filter. Maulik §117 (Ashish §70): every anti-cheat action shows.
 */
const CAPTAIN_HISTORY_ROUTES: ReadonlyArray<[string, CaptainHistoryDecision]> =
  [
    ['reports/admin/[^/]+/dismiss', 'report_dismissed'],
    ['support/admin/report-cases/[^/]+/remove-username', 'name_removed'],
    ['support/admin/report-cases/[^/]+/suspend', 'suspended'],
    ['support/admin/appeals/[^/]+/decision', 'appeal_decided'],
    ['anti-cheat/admin/flags/[^/]+/suspend', 'anti_cheat_suspended'],
    ['anti-cheat/admin/flags/[^/]+/release', 'anti_cheat_released'],
    ['anti-cheat/admin/flags/[^/]+/void', 'anti_cheat_voided'],
    ['anti-cheat/admin/flags/[^/]+/reclaim', 'anti_cheat_reclaimed'],
    ['support/admin/players/[^/]+/ban', 'blocked'],
    ['support/admin/players/[^/]+/unblock', 'unblocked'],
  ];

const ROUTE_PREFIX = '^/*(?:api/(?:v\\d+/)?)?';

/** One pattern for the repository query: any Captain's history route. */
export const CAPTAIN_HISTORY_ROUTE = new RegExp(
  `${ROUTE_PREFIX}(?:${CAPTAIN_HISTORY_ROUTES.map(([p]) => p).join('|')})$`,
);

/** The decision type of a stored route, or null when it is not one. */
export function captainHistoryDecision(
  route: string | null | undefined,
): CaptainHistoryDecision | null {
  if (!route) return null;
  for (const [pattern, decision] of CAPTAIN_HISTORY_ROUTES) {
    if (new RegExp(`${ROUTE_PREFIX}${pattern}$`).test(route)) return decision;
  }
  return null;
}

/**
 * Ashish rows 20–21: the history also lists the ADM-17b Inbox notices sent
 * to this Captain (audit target `inbox_notice:<id>`, written by the admin
 * website, recipients in `after.userIds`). Only title, sender, time and
 * reason are shown; never the text or the other recipients.
 */
export const CAPTAIN_HISTORY_NOTICE_PREFIX = 'inbox_notice:';

/**
 * Config key → menu area of the admin page that edits it (admin
 * `nav.config.ts`). Every key in `CONFIG_REGISTRY` must be listed (spec).
 */
export const CONFIG_KEY_MODULE: Readonly<Record<string, AuditModule>> = {
  // Live Ops: Lobby Config, popups, Maintenance & Version, Prosperity,
  // Events calendar, Item catalog, Battle Passes, experiments.
  lobby: 'liveops',
  club_car_grab: 'liveops',
  matchmaking: 'liveops',
  scene_loading: 'liveops',
  bot_skill: 'liveops',
  popups: 'liveops',
  lobby_background: 'liveops',
  version_policy: 'liveops',
  maintenance: 'liveops',
  prosperity: 'liveops',
  live_events: 'liveops',
  plates: 'liveops',
  starter: 'liveops',
  earned_editions: 'liveops',
  battle_passes: 'liveops',
  flags: 'liveops',
  ab: 'liveops',
  ab_roles: 'liveops',
  // Design: Economy values (economy + store prices), Rank rules, Scoring,
  // Achievements, Level rewards, Install attribution.
  scoring: 'design',
  rank: 'design',
  economy: 'design',
  store: 'design',
  ach_defs: 'design',
  level_rewards: 'design',
  analytics_attribution: 'design',
  // Season & Pass.
  season_calendar: 'progression',
  season_trails: 'progression',
  mission_boards: 'progression',
  daily_reward: 'progression',
  daily_reward_weeks: 'progression',
  // Store: purchases and the plate economy.
  iap: 'store',
  subscriptions: 'store',
  plate_tiers: 'store',
  // Players: support, privacy and anti-cheat settings.
  anti_cheat_layers: 'players',
  account_privacy: 'players',
  help_centre: 'players',
  legal: 'players',
  // Social.
  crew: 'social',
  chat_filter: 'social',
  // Push notifications.
  notif: 'notifications',
  notif_guardrails: 'notifications',
  calendar_windows: 'notifications',
};

/** Target prefixes (before the first `:`) other than `config`. */
const TARGET_MODULE: Readonly<Record<string, AuditModule>> = {
  notif: 'notifications',
  notif_segment_request: 'notifications',
  notif_image: 'notifications',
  ab: 'liveops',
  experiment: 'liveops',
  ab_autostop_rule: 'liveops',
  catalog: 'liveops', // Item catalog page (Live Ops menu)
  dropday: 'liveops',
  ranked_activation: 'liveops',
  auction: 'store',
  design_change: 'design',
  user: 'players',
  player: 'players',
  inventory: 'players',
  anti_cheat_flag: 'players',
  iap_review: 'players',
  report_case: 'players',
  suspension: 'players',
  inbox_notice: 'players',
  staff: 'audit',
};

/**
 * Route patterns (path after the leading `/`, `api/vN/` dropped), first match
 * wins. `config/admin/:key/...` resolves by key. Dev seed / reset routes map to
 * the area that owns their data.
 */
const ROUTE_MODULE: ReadonlyArray<[RegExp, AuditModule | 'config_key']> = [
  [/^config\/admin\/(maintenance|version-policy)(\/|$)/, 'liveops'],
  [/^config\/admin\/(:key|[a-z_]+)(\/|$)/, 'config_key'],
  [/^v1\/admin\//, 'notifications'],
  [/^(ab\/admin|ranked-activation\/admin|game-setting)(\/|$)/, 'liveops'],
  [/^(catalog\/admin|plates\/admin)(\/|$)/, 'liveops'],
  [/^(plate-auction\/admin|store\/admin)(\/|$)/, 'store'],
  [
    /^(design-change\/admin|achievement-progress|leaderboard|level-progress)(\/|$)/,
    'design',
  ],
  [/^(missions|player-rank-state|reward)(\/|$)/, 'progression'],
  [
    /^(support\/admin|reports\/admin|anti-cheat\/admin|admin\/qa|wallet\/admin|inventory|recent-player)(\/|$)/,
    'players',
  ],
  // EV-025: the admin panel's crew create / delete / remove member.
  [/^crew\/admin(\/|$)/, 'social'],
];

/** True for a stored `module` value in the current list (older rows had chips). */
export const isAuditModule = (v: unknown): v is AuditModule =>
  typeof v === 'string' && (AUDIT_MODULES as readonly string[]).includes(v);

/**
 * Module of one audit row, or null when nothing in the table matches (the
 * spec keeps every audited game route and config key mapped).
 */
export function auditModuleOf(
  target: string | null | undefined,
  route?: string | null,
): AuditModule | null {
  if (target) {
    const [head, rest = ''] = target.split(':', 2);
    if (head === 'config') {
      const byKey = CONFIG_KEY_MODULE[rest.split(/[@.]/, 1)[0]];
      if (byKey) return byKey;
    } else {
      const byTarget = TARGET_MODULE[head.split(/[@.]/, 1)[0]];
      if (byTarget) return byTarget;
    }
  }
  if (route) {
    const path = route.replace(/^\/+/, '').replace(/^api\/(v\d+\/)?/, '');
    for (const [pattern, module] of ROUTE_MODULE) {
      const m = path.match(pattern);
      if (!m) continue;
      if (module !== 'config_key') return module;
      const byKey = CONFIG_KEY_MODULE[m[1]];
      if (byKey) return byKey;
    }
  }
  return null;
}
