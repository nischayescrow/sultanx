/**
 * BF34b #6 · ADM-39 module chips (board): All / Lobby Config / Release /
 * Prosperity / Live ops / Players / Notifications / Experiments.
 *
 * Copy of DriftGame `admin-audit/audit-module.ts` (change both together),
 * plus the admin BFF's own targets and routes (`admin/<area>…`). DriftGame
 * rows written since BF34b store `module`; older rows and admin rows written
 * before this field are derived here: by target first, else by route, else
 * `other` (shown under "All" only).
 */
export const AUDIT_MODULES = [
  'lobby_config',
  'release',
  'prosperity',
  'live_ops',
  'players',
  'notifications',
  'experiments',
  'other',
] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];
/** The chips a search can filter on (`other` is the "All" remainder). */
export type AuditModuleChip = Exclude<AuditModule, 'other'>;

export const isAuditModuleChip = (v: unknown): v is AuditModuleChip =>
  typeof v === 'string' &&
  v !== 'other' &&
  (AUDIT_MODULES as readonly string[]).includes(v);

/** Config keys per chip (DriftGame copy); keys not listed are `other`. */
const CONFIG_KEY_MODULE: Readonly<Record<string, AuditModule>> = {
  lobby: 'lobby_config',
  club_car_grab: 'lobby_config',
  matchmaking: 'lobby_config',
  bot_skill: 'lobby_config',
  version_policy: 'release',
  maintenance: 'release',
  prosperity: 'prosperity',
  notif: 'notifications',
  notif_guardrails: 'notifications',
  calendar_windows: 'notifications',
  ab: 'experiments',
  ab_roles: 'experiments',
  live_events: 'live_ops',
  popups: 'live_ops',
  store: 'live_ops',
  starter: 'live_ops',
  battle_passes: 'live_ops',
  season_trails: 'live_ops',
  mission_boards: 'live_ops',
  daily_reward: 'live_ops',
  daily_reward_weeks: 'live_ops',
  earned_editions: 'live_ops',
  plates: 'live_ops',
  plate_tiers: 'live_ops',
};

/** Target heads (before the first `:`) other than config (DriftGame copy + admin). */
const TARGET_MODULE: Readonly<Record<string, AuditModule>> = {
  notif: 'notifications',
  notif_segment_request: 'notifications',
  notif_image: 'notifications',
  ab: 'experiments',
  experiment: 'experiments',
  user: 'players',
  player: 'players',
  inventory: 'players',
  anti_cheat_flag: 'players',
  iap_review: 'players',
  report_case: 'players',
  suspension: 'players',
  catalog: 'live_ops',
  auction: 'live_ops',
  dropday: 'live_ops',
  ranked_activation: 'lobby_config',
  ab_autostop_rule: 'experiments',
  // Admin BFF targets.
  inbox_notice: 'players',
  staff: 'other',
};

/** Admin rows on `admin/game-config/:key…` get the target `admin/game-config:<key>`. */
const ADMIN_CONFIG_TARGET = 'admin/game-config';

/**
 * Route patterns, matched after the leading `/` and any `api/vN/`. Plain
 * strings so one pattern serves both `RegExp` and Mongo `$regex`; they do not
 * overlap, so their order does not matter. Config routes
 * (`config/admin/<key>`, `admin/game-config/<key>`) resolve by key instead.
 */
const ROUTE_MODULE: ReadonlyArray<[string, AuditModule]> = [
  // DriftGame routes.
  ['config/admin/(maintenance|version-policy)', 'release'],
  ['v1/admin/', 'notifications'],
  ['ab/admin/', 'experiments'],
  [
    '(support/admin|reports|anti-cheat/admin|admin/qa|wallet/admin)(/|$)',
    'players',
  ],
  [
    '(live-events|catalog/admin|store|plates/admin|plate-auction/admin|battle-pass|missions)(/|$)',
    'live_ops',
  ],
  ['ranked-activation/admin', 'lobby_config'],
  // Admin BFF routes.
  ['admin/game-config/(maintenance|version-policy)', 'release'],
  ['admin/game-config/(store-rest|store-deals|daily-reward)(/|$)', 'live_ops'],
  ['admin/notif(/|$)', 'notifications'],
  ['admin/ab(/|$)', 'experiments'],
  ['admin/(ranked-activation|gamemode|car-grab-config)(/|$)', 'lobby_config'],
  [
    'admin/(inbox|player-lookup|user|wallet|support|anti-cheat|test-accounts|reports|delete-acc-req)(/|$)',
    'players',
  ],
  [
    'admin/(store|plate-auction|item-catalog|mission|reward|season)(/|$)',
    'live_ops',
  ],
];
const CONFIG_ROUTE = '(config/admin|admin/game-config)/';

const normalise = (route: string) =>
  route.replace(/^\/+/, '').replace(/^api\/(v\d+\/)?/, '');

export function auditModuleOf(
  target: string | null | undefined,
  route?: string | null,
): AuditModule {
  if (target) {
    const [head, rest = ''] = target.split(':', 2);
    if (head === 'config' || (head === ADMIN_CONFIG_TARGET && rest)) {
      const key = rest.split(/[@.]/, 1)[0];
      return CONFIG_KEY_MODULE[key] ?? 'other';
    }
    const byTarget = TARGET_MODULE[head.split(/[@.]/, 1)[0]];
    if (byTarget) return byTarget;
  }
  if (route) {
    const path = normalise(route);
    for (const [pattern, module] of ROUTE_MODULE) {
      if (new RegExp(`^${pattern}`).test(path)) return module;
    }
    const key = new RegExp(`^${CONFIG_ROUTE}([a-z_]+)(/|$)`).exec(path)?.[2];
    if (key) return CONFIG_KEY_MODULE[key] ?? 'other';
  }
  return 'other';
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const alt = (items: string[]) => items.map(escapeRe).join('|');
const ROUTE_PREFIX = '^/*(api/(v[0-9]+/)?)?';

/**
 * Mongo condition for one chip: rows that store `module`, plus rows without
 * it matched the way `auditModuleOf` derives it (a known target decides,
 * otherwise the route).
 */
export function moduleQuery(m: AuditModuleChip): Record<string, unknown> {
  const keys = Object.keys(CONFIG_KEY_MODULE).filter(
    (k) => CONFIG_KEY_MODULE[k] === m,
  );
  const heads = Object.keys(TARGET_MODULE).filter(
    (h) => TARGET_MODULE[h] === m,
  );
  const byTarget: Record<string, unknown>[] = [];
  if (keys.length) {
    byTarget.push({
      target: {
        $regex: `^(config|${escapeRe(ADMIN_CONFIG_TARGET)}):(${alt(keys)})([@.]|$)`,
      },
    });
  }
  if (heads.length) {
    byTarget.push({ target: { $regex: `^(${alt(heads)})([@.:]|$)` } });
  }
  const routes = ROUTE_MODULE.filter(([, mod]) => mod === m).map(([p]) => p);
  if (keys.length) routes.push(`${CONFIG_ROUTE}(${alt(keys)})(/|$)`);
  // Rows whose target decides the module (any module) skip the route rules.
  const knownTarget = new RegExp(
    `^(config:|${escapeRe(ADMIN_CONFIG_TARGET)}:.|(${alt(Object.keys(TARGET_MODULE))})([@.:]|$))`,
  );
  return {
    $or: [
      { module: m },
      {
        module: null,
        $or: [
          ...byTarget,
          {
            target: { $not: knownTarget },
            route: { $regex: `${ROUTE_PREFIX}(${routes.join('|')})` },
          },
        ],
      },
    ],
  };
}
