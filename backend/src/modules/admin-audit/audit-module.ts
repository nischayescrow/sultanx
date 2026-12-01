/**
 * BF34b #6 · ADM-39 module chips (board): All / Lobby Config / Release /
 * Prosperity / Live ops / Players / Notifications / Experiments. Every audit
 * row stores the module derived from its target (else its route); anything
 * outside the chips is `other` (shown under "All" only).
 *
 * The admin BFF keeps a copy of this mapping for rows written before the
 * field existed; change both together.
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

/** Config keys per chip; keys not listed are `other`. */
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

/** Target prefixes (before the first `:`) other than `config`. */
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
};

/** Route patterns (after the leading `/`) for rows with no known target. */
const ROUTE_MODULE: ReadonlyArray<[RegExp, AuditModule]> = [
  [/^config\/admin\/(maintenance|version-policy)/, 'release'],
  [/^config\/admin\/([a-z_]+)/, 'other'], // resolved by key below
  [/^v1\/admin\//, 'notifications'],
  [/^ab\/admin\//, 'experiments'],
  [
    /^(support\/admin|reports|anti-cheat\/admin|admin\/qa|wallet\/admin)(\/|$)/,
    'players',
  ],
  [
    /^(live-events|catalog\/admin|store|plates\/admin|plate-auction\/admin|battle-pass|missions)(\/|$)/,
    'live_ops',
  ],
  [/^ranked-activation\/admin/, 'lobby_config'],
];

export function auditModuleOf(
  target: string | null | undefined,
  route?: string | null,
): AuditModule {
  if (target) {
    const [head, rest = ''] = target.split(':', 2);
    if (head === 'config') {
      const key = rest.split(/[@.]/, 1)[0];
      return CONFIG_KEY_MODULE[key] ?? 'other';
    }
    const byTarget = TARGET_MODULE[head.split(/[@.]/, 1)[0]];
    if (byTarget) return byTarget;
  }
  if (route) {
    const path = route.replace(/^\/+/, '').replace(/^api\/(v\d+\/)?/, '');
    for (const [pattern, module] of ROUTE_MODULE) {
      const m = path.match(pattern);
      if (!m) continue;
      if (module === 'other' && m[1]) return CONFIG_KEY_MODULE[m[1]] ?? 'other';
      return module;
    }
  }
  return 'other';
}
