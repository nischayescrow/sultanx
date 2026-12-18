import * as z from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { SCORING_CONSTANTS_V1 } from '@/modules/scoring/constants.v1';
import { scoringSchema } from './scoring.schema';
import { flagsSchema } from './flags.schema';
import {
  LOBBY_DEFAULTS,
  LobbyConfig,
  lobbySchema,
  upgradeStoredLobby,
} from './lobby.schema';
import {
  CAR_GRAB_DEFAULTS,
  carGrabSchema,
  upgradeStoredCarGrab,
} from './club.schema';
import {
  PROSPERITY_DEFAULTS,
  prosperitySchema,
  upgradeStoredProsperity,
} from './prosperity.schema';
import {
  SEASON_CALENDAR_DEFAULTS,
  seasonCalendarSchema,
} from './season-calendar.schema';
import { RANK_DEFAULTS, rankSchema, upgradeStoredRank } from './rank.schema';
import {
  ECONOMY_DEFAULTS,
  economySchema,
  upgradeStoredEconomy,
} from './economy.schema';
import { ACH_DEFS_DEFAULTS, achDefsSchema } from './ach-defs.schema';
import {
  LEVEL_REWARDS_DEFAULTS,
  levelRewardsSchema,
  upgradeStoredLevelRewards,
} from './level-rewards.schema';
import {
  liveMissionPassChange,
  MISSION_BOARDS_DEFAULTS,
  missionBoardsSchema,
} from './mission-boards.schema';
import {
  SEASON_TRAILS_DEFAULTS,
  seasonTrailsSchema,
} from './season-trails.schema';
import {
  AB_DEFAULTS,
  AbConfig,
  AbExperiment,
  abSchema,
  upgradeStoredAb,
} from './ab.schema';
import { AB_ROLES_DEFAULTS, abRolesSchema } from './ab-roles.schema';
import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
  liveBattlePassChange,
} from './battle-passes.schema';
import {
  DAILY_REWARD_DEFAULTS,
  dailyRewardSchema,
  upgradeStoredDailyReward,
} from './daily-reward.schema';
import {
  DAILY_REWARD_WEEKS_DEFAULTS,
  dailyRewardWeeksSchema,
} from './daily-reward-weeks.schema';
import {
  VERSION_POLICY_DEFAULTS,
  versionPolicySchema,
} from './version-policy.schema';
import { MAINTENANCE_DEFAULTS, maintenanceSchema } from './maintenance.schema';
import {
  POPUPS_DEFAULTS,
  popupsSchema,
  upgradeStoredPopups,
} from './popups.schema';
import { NOTIF_DEFAULTS, notifSchema } from './notif.schema';
import {
  NOTIF_GUARDRAILS_DEFAULTS,
  notifGuardrailsSchema,
  upgradeStoredNotifGuardrails,
} from './notif-guardrails.schema';
import {
  CALENDAR_WINDOWS_DEFAULTS,
  calendarWindowsSchema,
} from './calendar-windows.schema';
import {
  ACCOUNT_PRIVACY_DEFAULTS,
  accountPrivacySchema,
  upgradeStoredAccountPrivacy,
} from './account-privacy.schema';
import { CREW_DEFAULTS, crewSchema } from './crew.schema';
import { CHAT_FILTER_DEFAULTS, chatFilterSchema } from './chat-filter.schema';
import { HELP_CENTRE_DEFAULTS, helpCentreSchema } from './help-centre.schema';
import { LEGAL_DEFAULTS, legalSchema } from './legal.schema';
import { PLATE_TIERS_DEFAULTS, plateTiersSchema } from './plate-tiers.schema';
import { PLATES_DEFAULTS, platesSchema } from './plates.schema';
import { BOT_SKILL_DEFAULTS, botSkillSchema } from './bot-skill.schema';
import { MATCHMAKING_DEFAULTS, matchmakingSchema } from './matchmaking.schema';
import {
  SCENE_LOADING_DEFAULTS,
  sceneLoadingSchema,
} from './scene-loading.schema';
import { STORE_DEFAULTS, StoreConfig, storeSchema } from './store.schema';
import { IAP_DEFAULTS, iapPriceChange, iapSchema } from './iap.schema';
import {
  SUBSCRIPTIONS_DEFAULTS,
  subscriptionsPriceChange,
  subscriptionsSchema,
} from './subscriptions.schema';
import {
  EARNED_EDITIONS_DEFAULTS,
  earnedEditionPriceChange,
  earnedEditionsSchema,
} from './earned-editions.schema';
import {
  LIVE_EVENTS_DEFAULTS,
  liveEventPriceChange,
  liveEventsSchema,
} from './live-events.schema';
import {
  STARTER_DEFAULTS,
  starterSchema,
  upgradeStoredStarter,
} from './starter.schema';
import {
  ANALYTICS_ATTRIBUTION_DEFAULTS,
  analyticsAttributionSchema,
} from './analytics-attribution.schema';
import {
  ANTI_CHEAT_LAYERS_DEFAULTS,
  antiCheatLayersSchema,
} from './anti-cheat-layers.schema';
import {
  LOBBY_BACKGROUND_DEFAULTS,
  lobbyBackgroundSchema,
} from './lobby-background.schema';

export interface ConfigKeyDef<S extends z.ZodType = z.ZodType> {
  schema: S;
  /** Seeded as version 1 when the key has no entry yet. */
  defaults: z.infer<S>;
  /** Staff roles besides ADMIN that may edit the key (admin API, T35). */
  editors: readonly UserRole[];
  /**
   * Why activating `next` over `current` needs LEAD (or ADMIN) approval, or
   * null when it does not (admin decisions 2026-10-22: Prosperity, rank,
   * prices, High-tier A/B, ranked activation).
   */
  approval?: (next: z.infer<S>, current: z.infer<S>) => string | null;
  /**
   * The only roles that may sign off this key's changes; ADMIN is not implied
   * (BF61 A2-I2, Ashish 2026-12-14, Lobby Config #11, ADM-47: only LEAD
   * approves Prosperity; ADMIN = everything except LEAD approvals). The login
   * that drafted a version can never approve it. Unset: LEAD or ADMIN.
   */
  approvers?: readonly UserRole[];
  /** Maps a stored payload of an older shape to the current one (reads only). */
  upgradeStored?: (stored: unknown) => unknown;
  /**
   * The key is written only through this dedicated route (e.g. the kill
   * switch, which re-checks the password); the generic T35 write routes
   * refuse it.
   */
  writeVia?: string;
  /**
   * BF68 A1: the key changes only through the GDD (Lobby Config #2), never
   * through this API: every draft, go-live and rollback is refused, for every
   * role including ADMIN. Reading the live value and the history stays open.
   * The text says how a change is asked for.
   */
  gddOnly?: string;
  /** Every draft, activation and rollback needs a reason (Guardrail Config "edit = Admin + reason"). */
  reasonRequired?: boolean;
  /**
   * SX-79 · PC1 MF1 A6 (Lobby Config #2): every draft's reason carries a GDD
   * reference ("GDD: Economy #4"), because these values change in the GDD
   * first. The admin form joins it as "<reason> · GDD: <ref>".
   */
  gddRefRequired?: boolean;
  description: string;
}

function defineKey<S extends z.ZodType>(def: ConfigKeyDef<S>): ConfigKeyDef<S> {
  return def;
}

/** Ranked activation: a ranked switch (Royal Chase, DHC Mini) turned on. */
function rankedActivation(
  next: LobbyConfig,
  current: LobbyConfig,
): string | null {
  const modes = (['royal_chase', 'dhc_mini'] as const).filter(
    (mode) =>
      next.modes[mode].ranked_enabled && !current.modes[mode].ranked_enabled,
  );
  return modes.length > 0 ? `ranked activation: ${modes.join(', ')}` : null;
}

/**
 * Store changes that need LEAD approval:
 * - deals change prices: Daily Deal depth / overrides or a Seasonal Sale
 *   (Discount Engine #32: Bilkesh signs off items and depth; admin decisions
 *   2026-10-22: prices);
 * - BF34a NEW-4 (Ashish 2026-11-30 #9, Maulik §98): the drop calendar and
 *   the Re-Drops (Bilkesh approves each drop, like a price change);
 * - BF68 A2 (Lobby Config #11: deals and prices): the rental **prices**. The
 *   other `rentals` fields (Test Drive minutes, NT-015 lead times) are not
 *   prices and need no approval.
 */
export function storeApprovalChange(
  next: StoreConfig,
  current: StoreConfig,
): string | null {
  const prices: string[] = [];
  if (!isDeepStrictEqual(next.daily_deal, current.daily_deal))
    prices.push('Daily Deal');
  if (!isDeepStrictEqual(next.sales, current.sales))
    prices.push('Seasonal Sales');
  if (!isDeepStrictEqual(next.rentals.prices, current.rentals.prices))
    prices.push('Rental prices');
  const drops: string[] = [];
  if (!isDeepStrictEqual(next.drops, current.drops)) drops.push('drops');
  if (!isDeepStrictEqual(next.redrops, current.redrops)) drops.push('Re-Drops');
  const parts = [
    ...(prices.length ? [`store prices: ${prices.join(', ')}`] : []),
    ...(drops.length ? [`store ${drops.join(', ')}`] : []),
  ];
  return parts.length > 0 ? parts.join('; ') : null;
}

/**
 * BF68 B4 (A/B Kill switch & ramp: pause = serve control, state change < 1
 * min): stopping a running test needs no LEAD sign-off. Only a change whose
 * ONLY difference is `state` running / paused → paused / concluded counts.
 * Resuming, ramping up, any other field in the same save, a new or removed
 * experiment still need LEAD.
 */
function isStopOnly(e: AbExperiment, old: AbExperiment | undefined): boolean {
  if (!old) return false;
  if (e.state !== 'paused' && e.state !== 'concluded') return false;
  if (old.state !== 'running' && old.state !== 'paused') return false;
  return isDeepStrictEqual({ ...e, state: old.state }, old);
}

/** A High-tier experiment added or changed (A/B Governance); a stop is exempt. */
function highTierAbChange(next: AbConfig, current: AbConfig): string | null {
  const before = new Map(current.experiments.map((e) => [e.exp_id, e]));
  const changed = next.experiments.filter(
    (e) =>
      e.risk_tier === 'high' &&
      !isDeepStrictEqual(e, before.get(e.exp_id)) &&
      !isStopOnly(e, before.get(e.exp_id)),
  );
  return changed.length > 0
    ? `High-tier A/B: ${changed.map((e) => e.exp_id).join(', ')}`
    : null;
}

/**
 * Every remote config key the server owns (Handoff D5). Payloads are
 * validated with the key's zod schema on every write; strict objects reject
 * unknown fields, which is how LC-R2 keeps scoring out of lobby payloads.
 * Key names are snake_case (they are stored as Mongo values and map keys).
 */
export const CONFIG_REGISTRY = {
  scoring: defineKey({
    schema: scoringSchema,
    defaults: SCORING_CONSTANTS_V1,
    editors: [],
    gddOnly:
      'the GDD (Lobby Config #2); ask for a change with "Propose a design change"',
    description: 'Drift scoring constants (HUD + server scorer)',
  }),
  flags: defineKey({
    schema: flagsSchema,
    defaults: {},
    editors: [UserRole.LIVE_OPS],
    description: 'Client feature flags',
  }),
  lobby: defineKey({
    schema: lobbySchema,
    defaults: LOBBY_DEFAULTS,
    editors: [UserRole.LIVE_OPS],
    approval: rankedActivation,
    upgradeStored: upgradeStoredLobby,
    description:
      'Lobby Config: mode on/off, queue knobs, Drift Club rooms, bot-fill wait',
  }),
  club_car_grab: defineKey({
    schema: carGrabSchema,
    defaults: CAR_GRAB_DEFAULTS,
    editors: [UserRole.LIVE_OPS],
    upgradeStored: upgradeStoredCarGrab,
    description: 'Drift Club Car Grab & Swap',
  }),
  prosperity: defineKey({
    schema: prosperitySchema,
    defaults: PROSPERITY_DEFAULTS,
    // Live Ops edits, LEAD approves (admin decision 2026-10-22). BF61 A2-I2
    // (Ashish 2026-12-14): only LEAD, never the login that drafted it.
    editors: [UserRole.LIVE_OPS],
    approval: () => 'Prosperity Index change',
    approvers: [UserRole.LEAD],
    upgradeStored: upgradeStoredProsperity,
    description:
      'Prosperity Index (Royal Treasury Rate) and per-source fine-tune',
  }),
  season_calendar: defineKey({
    schema: seasonCalendarSchema,
    defaults: SEASON_CALENDAR_DEFAULTS,
    editors: [],
    description:
      'Season list (Asia/Riyadh): id, start month, months, Battle Passes (B8)',
  }),
  rank: defineKey({
    schema: rankSchema,
    defaults: RANK_DEFAULTS,
    editors: [UserRole.DESIGN],
    gddRefRequired: true,
    approval: () => 'rank rule change',
    upgradeStored: upgradeStoredRank,
    description:
      'Rank placeholders: RankXP streak scope (G-08), season soft reset (G-09)',
  }),
  economy: defineKey({
    schema: economySchema,
    defaults: ECONOMY_DEFAULTS,
    editors: [UserRole.DESIGN],
    gddRefRequired: true,
    upgradeStored: upgradeStoredEconomy,
    description:
      'Economy amounts and alerts: level-up RC, Base pay RC, daily RC alert, achievement tier RC, rank promotion RC, mission RC table (ADM-42)',
  }),
  ach_defs: defineKey({
    schema: achDefsSchema,
    defaults: ACH_DEFS_DEFAULTS,
    // ADM-46: Design or Admin edits, Ashish reviews; no LEAD approval.
    editors: [UserRole.DESIGN],
    description:
      'Achievements: 7 × 5 tier thresholds, tier titles, counting scope (Achievements R1–R6; MF5)',
  }),
  level_rewards: defineKey({
    schema: levelRewardsSchema,
    defaults: LEVEL_REWARDS_DEFAULTS,
    upgradeStored: upgradeStoredLevelRewards,
    // ADM-49: Design or Admin sets the item per level, Ashish reviews; no LEAD approval.
    editors: [UserRole.DESIGN],
    description:
      'Player Level rewards: one item per level L1–L50 in 5 sets; category, rarity and milestones fixed to the GDD (Level Rewards; ADM-49; M08)',
  }),
  mission_boards: defineKey({
    schema: missionBoardsSchema,
    defaults: MISSION_BOARDS_DEFAULTS,
    // ADM-48: Design or Admin edit; the Live Ops manager approves a live pass.
    editors: [UserRole.DESIGN],
    approval: (next, current) => liveMissionPassChange(next, current),
    description:
      'Mission boards per pass: 56 daily + 24 weekly missions with BPXP per mission; RC from economy (Mission Machine; ADM-48; MF5)',
  }),
  battle_passes: defineKey({
    schema: battlePassesSchema,
    defaults: BATTLE_PASSES_DEFAULTS,
    // Live Ops schedules passes; a live pass, prices or rules need LEAD approval
    // (Premium never discounted, Battle Pass S1 Rules #5).
    editors: [UserRole.LIVE_OPS],
    approval: (next, current) => liveBattlePassChange(next, current),
    description:
      'Battle Passes: one per calendar month, 30 tiers x 170 BPXP, free + Premium rewards, Premium and catch-up RG prices, 7-day grace (Battle Pass S1; M23)',
  }),
  season_trails: defineKey({
    schema: seasonTrailsSchema,
    defaults: SEASON_TRAILS_DEFAULTS,
    // Live ops assigns each season's TRL IDs (Rank Rewards Open Item 1).
    editors: [UserRole.LIVE_OPS],
    description:
      'Season-end Drift Trail IDs per season: base + 4 rank tints (Rank Rewards R4; MF5)',
  }),
  ab: defineKey({
    schema: abSchema,
    defaults: AB_DEFAULTS,
    // Who drafts, approves and ramps comes from `ab_roles` per action
    // (M26 Maulik §65 M1), not from `editors`; freeze windows are a guard.
    editors: [],
    approval: highTierAbChange,
    // BF34a NEW-7: EX-006 param `daily_reward.bonus_rc_shape` →
    // `daily_calendar.daily_rc` in versions stored before the rename.
    upgradeStored: upgradeStoredAb,
    description:
      'A/B experiment registry: layers, traffic, variants (T37); roles per action from ab_roles',
  }),
  ab_roles: defineKey({
    schema: abRolesSchema,
    defaults: AB_ROLES_DEFAULTS,
    editors: [],
    reasonRequired: true,
    description:
      'A/B roles per action (create, edit, approve, ramp); GDD Governance "Admin roles" (BF34a #15)',
  }),
  daily_reward: defineKey({
    schema: dailyRewardSchema,
    defaults: DAILY_REWARD_DEFAULTS,
    editors: [UserRole.DESIGN],
    upgradeStored: upgradeStoredDailyReward,
    description:
      'Daily Reward fixed days: RC and LXP boosts of Days 1, 2, 4, 6, legacy bumper switch (P5.7)',
  }),
  daily_reward_weeks: defineKey({
    schema: dailyRewardWeeksSchema,
    defaults: DAILY_REWARD_WEEKS_DEFAULTS,
    // Live-ops sets each week's items before it starts (DR R4); no approval rule.
    editors: [UserRole.LIVE_OPS],
    description:
      'Daily Reward weekly items: Day 3/5/7 per ISO week, Launch weeks 1–8 used once (DR R4, R12; MF4)',
  }),
  version_policy: defineKey({
    schema: versionPolicySchema,
    defaults: VERSION_POLICY_DEFAULTS,
    editors: [UserRole.LIVE_OPS],
    description:
      'App version gates: MSV, recommended, latest, store URLs, releases (P8.2.3)',
  }),
  maintenance: defineKey({
    schema: maintenanceSchema,
    defaults: MAINTENANCE_DEFAULTS,
    editors: [UserRole.LIVE_OPS],
    description:
      'Whole-game maintenance: scheduled window or emergency (P8.2.5–6)',
  }),
  lobby_background: defineKey({
    schema: lobbyBackgroundSchema,
    defaults: LOBBY_BACKGROUND_DEFAULTS,
    // Admin / Live Ops (Lobby Config #8); one admin can act alone, optional
    // reason, every change logged (#9–11, #35).
    editors: [UserRole.LIVE_OPS],
    description:
      'Lobby (LOB-01) background: manual background + schedules (server clock, no overlap; a live schedule overrides the manual one), picked from the 5 backgrounds in the build, default Desert Plaza (Lobby Config #33–35 + Lobby Backgrounds; ADM-51; BF42)',
  }),
  popups: defineKey({
    schema: popupsSchema,
    defaults: POPUPS_DEFAULTS,
    // One admin can act alone, no second approval (LC-R11, ADM-07).
    editors: [UserRole.LIVE_OPS],
    // Maulik §102 #3: a stored global cap above 1 reads as 1.
    upgradeStored: upgradeStoredPopups,
    description:
      'Lobby surfacing popups: target, copy, window, priority, caps, cooldown, audience (LC-R18, M05)',
  }),
  notif: defineKey({
    schema: notifSchema,
    defaults: NOTIF_DEFAULTS,
    editors: [],
    writeVia: 'POST /v1/admin/killswitch',
    description:
      'Push kill switch: global + 6 category flags, checked before every send batch (Notifications R13, ADM-26, M07)',
  }),
  notif_guardrails: defineKey({
    schema: notifGuardrailsSchema,
    defaults: NOTIF_GUARDRAILS_DEFAULTS,
    editors: [],
    reasonRequired: true,
    upgradeStored: upgradeStoredNotifGuardrails,
    description:
      'Push guardrails: cap values 2/6/4/8 and quiet-hour bounds (ADM-29, M07)',
  }),
  calendar_windows: defineKey({
    schema: calendarWindowsSchema,
    defaults: CALENDAR_WINDOWS_DEFAULTS,
    editors: [],
    reasonRequired: true,
    description:
      'Shared live-ops calendar: Ramadan dates + SG-14 geos and freeze windows (Notifications, A/B Testing, Live Ops; M07)',
  }),
  account_privacy: defineKey({
    schema: accountPrivacySchema,
    defaults: ACCOUNT_PRIVACY_DEFAULTS,
    editors: [],
    reasonRequired: true,
    upgradeStored: upgradeStoredAccountPrivacy,
    description:
      'Profile-viewer list default override (OI-020, Legal Rule 7); null = GDD default On (M12)',
  }),
  crew: defineKey({
    schema: crewSchema,
    defaults: CREW_DEFAULTS,
    // Design sets the rule and thresholds; live ops adds each season's emblems.
    editors: [UserRole.DESIGN, UserRole.LIVE_OPS],
    description:
      'Crew score qualified-member matches, season Tier I–V thresholds, season theme + tier emblem IDs (Crew System R11, R13; M11)',
  }),
  chat_filter: defineKey({
    schema: chatFilterSchema,
    defaults: CHAT_FILTER_DEFAULTS,
    editors: [UserRole.DESIGN],
    description:
      'Chat filter word lists, Arabic + English, on Crew Chat, Crew Name and Tag (Chat System R9; M11). Dev list until the production list (Ashish)',
  }),
  help_centre: defineKey({
    schema: helpCentreSchema,
    defaults: HELP_CENTRE_DEFAULTS,
    editors: [],
    description:
      'Help Centre topics, article titles, steps and store support links (Customer Support rules 3, 4, 8; SET-16; M13). Article texts from Ashish',
  }),
  legal: defineKey({
    schema: legalSchema,
    defaults: LEGAL_DEFAULTS,
    editors: [],
    reasonRequired: true,
    description:
      'Legal documents: titles, URLs, updated dates and reader sections (SET-15; M13). Texts, URLs and dates from counsel',
  }),
  plate_tiers: defineKey({
    schema: plateTiersSchema,
    defaults: PLATE_TIERS_DEFAULTS,
    // Design owns the lists; live ops adds Crown headline numbers and names (Rules #10).
    editors: [UserRole.DESIGN, UserRole.LIVE_OPS],
    description:
      'Plate tag lists: Crown (1–2 digits, code A repeats, headline numbers, names) and Heritage (Hijri years, national days, founding years, dialling codes, 00X); the server works out every plate tag from them (Number Plate Economy #10, #21, #29, Plate Tiers; M16)',
  }),
  plates: defineKey({
    schema: platesSchema,
    defaults: PLATES_DEFAULTS,
    // Design tunes prices and ladders; live ops runs drops and Crown batches.
    editors: [UserRole.DESIGN, UserRole.LIVE_OPS],
    description:
      'Number plates: shop class prices (Standard 50 … Prestige 2,500 RC, code A x2 cap 5,000), direct-buy RG rate (10 RC = 1 RG, never an exchange), search suggestions, Plate Drop Day (Sunday 8 PM GST, 72 h), Crown auctions (1,000 RG, +100, 24-72 h, +2 min anti-snipe, 2 h VIP window) and 2-digit batches (20 per country, reserve 500, +50, 24 h, lead cap 3) (Number Plate Economy; M20)',
  }),
  bot_skill: defineKey({
    schema: botSkillSchema,
    defaults: BOT_SKILL_DEFAULTS,
    // Engineering (Game Modes #40): server config, not an admin design value.
    editors: [],
    reasonRequired: true,
    description:
      'Bot driving skill per rank band: speed, angle, drift and gap ranges of the server-authored bot trace, so a bot plays like a Captain of that rank; matches pin their version (Game Modes #40; BF8). Engineering starting values until tuned from soft-launch data',
  }),
  matchmaking: defineKey({
    schema: matchmakingSchema,
    defaults: MATCHMAKING_DEFAULTS,
    // Engineering defaults in server config (Lobby Config #29).
    editors: [],
    reasonRequired: true,
    description:
      "Auto Room queue timings: poll 2 s, silent search 15 s, forming grace 60 s, match start window 5 min, 'Search stopped' 15 s after the countdown (Lobby Config #29; BF8)",
  }),
  scene_loading: defineKey({
    schema: sceneLoadingSchema,
    defaults: SCENE_LOADING_DEFAULTS,
    // Server config values (Game Modes Structure #51), not an admin design value.
    editors: [],
    reasonRequired: true,
    description:
      "PLY-11 Scene Loading timings: on screen at least 1.5 s, 'Still loading…' after 20 s, a match / mode load fails after 45 s (disconnect before the start, no penalty; the back-to-Lobby load keeps waiting) (Game Modes Structure #47-49, #51; BF35)",
  }),
  store: defineKey({
    schema: storeSchema,
    defaults: STORE_DEFAULTS,
    // Live ops plans drops, pedestals, deals, sales and Re-Drops; deals, rental
    // prices, drops and Re-Drops need LEAD approval (BF34a NEW-4, BF68 A2).
    editors: [UserRole.LIVE_OPS],
    approval: storeApprovalChange,
    description:
      'Store front: weekly drop calendar (Thursday 8 PM GST), Mirage + Curated pedestals per week, Surfacing slot counts and rest rule, Daily Deal depth (20–30 %) and overrides, Seasonal Sales (25–50 %, 3–5 days), monthly Re-Drops, Souk Catalog switch, Top picks per segment (Store Design, Surfacing Engine, Discount Engine; M17)',
  }),
  earned_editions: defineKey({
    schema: earnedEditionsSchema,
    defaults: EARNED_EDITIONS_DEFAULTS,
    // Live ops lists the season's items (roster SX-093 is Ashish's); prices need LEAD approval.
    editors: [UserRole.LIVE_OPS],
    approval: earnedEditionPriceChange,
    description:
      'Earned Editions (STO-28): Drift Trail / Decal / Name Frame store items sold RC only at 5,000–10,000 RC, never RG, never discounted, with the Earned badge; empty by default (Store Catalog #4, Categories #25, Tycoon Economy; M21)',
  }),
  iap: defineKey({
    schema: iapSchema,
    defaults: IAP_DEFAULTS,
    // Live ops keeps packs and product ids; any change is a price change (LEAD approval).
    editors: [UserRole.LIVE_OPS],
    approval: iapPriceChange,
    description:
      'Real-money RG packs: the 6-pack ladder ($0.99 Handful 100 … $99.99 Treasury 15,000), bonus % and Popular / Best value flags, Google Play product ids, USD list prices (server only) and the VIP +10 % RG (Currency System › RG Packs; Store Design #4; M18)',
  }),
  subscriptions: defineKey({
    schema: subscriptionsSchema,
    defaults: SUBSCRIPTIONS_DEFAULTS,
    // Products are signed-off prices (LEAD approval); the lobby card rules and
    // the season member rewards are live-ops.
    editors: [UserRole.LIVE_OPS],
    approval: subscriptionsPriceChange,
    description:
      "Subscriptions (M19): Falcon Vault $4.99/wk (250 + 75 × 6 = 700 RG), Royal Vault $14.99/mo (750 + 50 × 30 = 2,250 RG every term), Sultan's VIP Circle $9.99/mo (no currency): Google Play product ids, USD list prices (server only), the LOB-06 lobby card rules (from Match 20, once per 7 days, dismiss = 14 days) and each season's member car (month 1) / accessory (month 2) (Subscriptions #1–16; Store Design #4)",
  }),
  live_events: defineKey({
    schema: liveEventsSchema,
    defaults: LIVE_EVENTS_DEFAULTS,
    // Live Ops schedules events (Live Events #3); Event Set deals and prices
    // need Bilkesh's approval (Lobby Config #11).
    editors: [UserRole.LIVE_OPS],
    approval: (next, current) => liveEventPriceChange(next, current),
    description:
      'Live Events: one record per event from the 4 templates (cultural + 7-day login calendar, LXP Boost weekend, limited-time store offer / Event Set, event missions); max 1 cultural + 1 boost live at once; Event Sets paused at launch (Live Events; Discount Engine; M24)',
  }),
  starter: defineKey({
    schema: starterSchema,
    defaults: STARTER_DEFAULTS,
    // M26c: ADM-15 Item catalog › Defaults (Live Ops screen); Design kept from BF11.
    editors: [UserRole.LIVE_OPS, UserRole.DESIGN],
    // BF11 payloads (`blank_photo` / `blank_frame`) read as the GDD names.
    upgradeStored: upgradeStoredStarter,
    description:
      'Starter Loadout placeholders (ADM-15 › Defaults): `default_photo` / `default_frame` = the art key an empty Photo / Photo Frame slot shows, final art Profile_100 + Frame_01; not an item, never in inventory or the Garage grid (Garage System › Starter Loadout, Equip Slots; BF11, M26c)',
  }),
  analytics_attribution: defineKey({
    schema: analyticsAttributionSchema,
    defaults: ANALYTICS_ATTRIBUTION_DEFAULTS,
    // ADMIN only until the creator_x link format is set (Ashish §39).
    editors: [],
    description:
      'Install attribution: Play referrer utm_source → ua_source creator_x / meta / organic, exact values then prefixes, unknown = organic; set once per Captain (Analytics User Properties; M25)',
  }),
  anti_cheat_layers: defineKey({
    schema: antiCheatLayersSchema,
    defaults: ANTI_CHEAT_LAYERS_DEFAULTS,
    // BF34a NEW-8: fixed per-layer defaults (Ashish #12); ADMIN only.
    editors: [],
    reasonRequired: true,
    description:
      'Anti-cheat default action + confidence per detection layer L1–L5, shown read-only as "Default (config)" on ADM-19a/19b; the reviewer picks the outcome, never the confidence (Anti-Cheat #6–#13; BF34a NEW-8)',
  }),
} as const;

export type ConfigRegistry = typeof CONFIG_REGISTRY;
export type ConfigKey = keyof ConfigRegistry;
export type ConfigPayload<K extends ConfigKey> = z.infer<
  ConfigRegistry[K]['schema']
>;

export const CONFIG_KEYS = Object.keys(CONFIG_REGISTRY) as ConfigKey[];

export function isConfigKey(value: string): value is ConfigKey {
  return (CONFIG_KEYS as string[]).includes(value);
}
