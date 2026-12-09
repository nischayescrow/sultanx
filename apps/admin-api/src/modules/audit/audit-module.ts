/**
 * ADM-39 audit `module` = the admin menu area of the page the change was made
 * on (Maulik §103 #2): the `AdminArea`s in `frontend/src/lib/access/
 * permissions.ts` less dashboard / staff / testAccounts / crewConfig (staff
 * rows go under `audit`, test accounts under `players`, Crew Config under
 * `social`, the menu group its page sits in).
 *
 * ONE table: `config:<key>` (DriftGame) and `admin/game-config:<key>` (admin)
 * targets map by key, other targets by prefix, else the route. Rows store it
 * when written; rows written before (no `module`, or a BF34b chip name) are
 * mapped the same way when read, no backfill.
 *
 * The config-key and target tables are a copy of DriftGame
 * `admin-audit/audit-module.ts` (change both together); the route table adds
 * the admin BFF's own routes. Unit test: every admin write route has a module.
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

/** True for a current module name (older rows may hold a BF34b chip name). */
export const isAuditModule = (v: unknown): v is AuditModule =>
  typeof v === 'string' && (AUDIT_MODULES as readonly string[]).includes(v);

/** Config key → menu area of the page that edits it (DriftGame copy). */
export const CONFIG_KEY_MODULE: Readonly<Record<string, AuditModule>> = {
  lobby: 'liveops',
  club_car_grab: 'liveops',
  matchmaking: 'liveops',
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
  scoring: 'design',
  rank: 'design',
  economy: 'design',
  store: 'design',
  ach_defs: 'design',
  level_rewards: 'design',
  analytics_attribution: 'design',
  season_calendar: 'progression',
  season_trails: 'progression',
  mission_boards: 'progression',
  daily_reward: 'progression',
  daily_reward_weeks: 'progression',
  iap: 'store',
  subscriptions: 'store',
  plate_tiers: 'store',
  anti_cheat_layers: 'players',
  account_privacy: 'players',
  help_centre: 'players',
  legal: 'players',
  crew: 'social',
  chat_filter: 'social',
  notif: 'notifications',
  notif_guardrails: 'notifications',
  calendar_windows: 'notifications',
};

/** Target heads (before the first `:`) other than config (DriftGame copy + admin). */
const TARGET_MODULE: Readonly<Record<string, AuditModule>> = {
  notif: 'notifications',
  notif_segment_request: 'notifications',
  notif_image: 'notifications',
  ab: 'liveops',
  experiment: 'liveops',
  ab_autostop_rule: 'liveops',
  catalog: 'liveops',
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

/** Admin rows on `admin/game-config/:key…` get the target `admin/game-config:<key>`. */
const ADMIN_CONFIG_TARGET = 'admin/game-config';

/**
 * Config routes resolve by key first (`config/admin/<key>`,
 * `admin/game-config/<key>`); a key not in the table falls to ROUTE_MODULE.
 */
const CONFIG_ROUTE = '(config/admin|admin/game-config)/';

/**
 * Route patterns, matched after the leading `/` and any `api/vN/`, first
 * match wins. Plain strings so one pattern serves both `RegExp` and Mongo
 * `$regex`. Dev seed / reset routes map to the area that owns their data.
 */
const ROUTE_MODULE: ReadonlyArray<[string, AuditModule]> = [
  // DriftGame routes.
  ['config/admin/(maintenance|version-policy)(/|$)', 'liveops'],
  ['v1/admin/', 'notifications'],
  ['(ab/admin|ranked-activation/admin|game-setting)(/|$)', 'liveops'],
  ['(catalog/admin|plates/admin)(/|$)', 'liveops'],
  ['(plate-auction/admin|store/admin)(/|$)', 'store'],
  [
    '(design-change/admin|achievement-progress|leaderboard|level-progress)(/|$)',
    'design',
  ],
  ['(missions|player-rank-state|reward)(/|$)', 'progression'],
  [
    '(support/admin|reports/admin|anti-cheat/admin|admin/qa|wallet/admin|inventory|recent-player)(/|$)',
    'players',
  ],
  // EV-025: the admin panel's crew create / delete / remove member.
  ['crew/admin(/|$)', 'social'],
  // Admin BFF routes.
  ['admin/game-config/(maintenance|version-policy)(/|$)', 'liveops'],
  ['admin/game-config/store-rest(/|$)', 'design'],
  [
    'admin/(ab|ranked-activation|warehouse|overview|car-grab-config|client-config|gamemode|game-setting|game-open|item-catalog|feedback-question)(/|$)',
    'liveops',
  ],
  [
    'admin/(design-change|achievement|challenge|leaderboard-settings|leaderboard|playerlevel|rank-config|score-config)(/|$)',
    'design',
  ],
  ['admin/(reward|mission|playerrank|season)(/|$)', 'progression'],
  ['admin/(asset-data|car|game-data|game-data-transaction)(/|$)', 'catalog'],
  ['admin/(store|plate-auction)(/|$)', 'store'],
  [
    'admin/(inbox|player-lookup|user|wallet|support|anti-cheat|test-accounts|reports|delete-acc-req|feedback|match-history|match-player-data)(/|$)',
    'players',
  ],
  ['admin/(crew|crew-config)(/|$)', 'social'],
  ['admin/notif(/|$)', 'notifications'],
  ['admin/(staff|audit|auth)(/|$)', 'audit'],
];

const normalise = (route: string) =>
  route.replace(/^\/+/, '').replace(/^api\/(v\d+\/)?/, '');

/** Module of one audit row, or null when nothing in the table matches. */
export function auditModuleOf(
  target: string | null | undefined,
  route?: string | null,
): AuditModule | null {
  if (target) {
    const [head, rest = ''] = target.split(':', 2);
    if (head === 'config' || head === ADMIN_CONFIG_TARGET) {
      const byKey = CONFIG_KEY_MODULE[rest.split(/[@.]/, 1)[0]];
      if (byKey) return byKey;
    } else {
      const byTarget = TARGET_MODULE[head.split(/[@.]/, 1)[0]];
      if (byTarget) return byTarget;
    }
  }
  if (route) {
    const path = normalise(route);
    const key = new RegExp(`^${CONFIG_ROUTE}([a-z_]+)(/|$)`).exec(path)?.[2];
    if (key && CONFIG_KEY_MODULE[key]) return CONFIG_KEY_MODULE[key];
    for (const [pattern, module] of ROUTE_MODULE) {
      if (new RegExp(`^${pattern}`).test(path)) return module;
    }
  }
  return null;
}

/** Module shown for a stored row: its own when current, else mapped on read. */
export const rowModule = (row: {
  module?: string | null;
  target?: string | null;
  route?: string | null;
}): AuditModule | null =>
  isAuditModule(row.module) ? row.module : auditModuleOf(row.target, row.route);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const alt = (items: string[]) => items.map(escapeRe).join('|');
const ROUTE_PREFIX = '^/*(api/(v[0-9]+/)?)?';
const CONFIG_TARGET = `(config|${escapeRe(ADMIN_CONFIG_TARGET)}):`;

/**
 * Mongo condition for one module: rows that store it, plus rows without a
 * current module matched the way `auditModuleOf` maps them (a known target
 * decides, else a known config route key, else the first route rule).
 */
export function moduleQuery(m: AuditModule): Record<string, unknown> {
  const allKeys = Object.keys(CONFIG_KEY_MODULE);
  const keys = allKeys.filter((k) => CONFIG_KEY_MODULE[k] === m);
  const heads = Object.keys(TARGET_MODULE).filter(
    (h) => TARGET_MODULE[h] === m,
  );
  const byTarget: Record<string, unknown>[] = [];
  if (keys.length) {
    byTarget.push({
      target: { $regex: `^${CONFIG_TARGET}(${alt(keys)})([@.:]|$)` },
    });
  }
  if (heads.length) {
    byTarget.push({ target: { $regex: `^(${alt(heads)})([@.:]|$)` } });
  }
  const knownTarget = new RegExp(
    `^(${CONFIG_TARGET}(${alt(allKeys)})([@.:]|$)|(${alt(Object.keys(TARGET_MODULE))})([@.:]|$))`,
  );
  const configRoute = (ks: string[]) =>
    `${ROUTE_PREFIX}${CONFIG_ROUTE}(${alt(ks)})(/|$)`;

  // The first route rule that matches decides: a rule for another module that
  // comes earlier excludes the row.
  const byRoute = ROUTE_MODULE.flatMap(([pattern, mod], i) => {
    if (mod !== m) return [];
    const earlier = ROUTE_MODULE.slice(0, i)
      .filter(([, other]) => other !== m)
      .map(([p]) => p);
    return [
      {
        $and: [
          { route: { $regex: `${ROUTE_PREFIX}(${pattern})` } },
          ...(earlier.length
            ? [
                {
                  route: {
                    $not: new RegExp(`${ROUTE_PREFIX}(${earlier.join('|')})`),
                  },
                },
              ]
            : []),
        ],
      },
    ];
  });
  const routeOr: Record<string, unknown>[] = [];
  if (keys.length) routeOr.push({ route: { $regex: configRoute(keys) } });
  if (byRoute.length) {
    routeOr.push({
      $and: [
        { route: { $not: new RegExp(configRoute(allKeys)) } },
        { $or: byRoute },
      ],
    });
  }
  return {
    $or: [
      { module: m },
      {
        module: { $nin: [...AUDIT_MODULES] },
        $or: [
          ...byTarget,
          ...(routeOr.length
            ? [{ target: { $not: knownTarget }, $or: routeOr }]
            : []),
        ],
      },
    ],
  };
}
