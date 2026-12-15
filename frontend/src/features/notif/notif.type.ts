import { formatPushDate } from "../push-notification/push-notification.type";

/** DriftGame notification admin API shapes (M07, ADM-22…29). Field names are the game's (snake_case). */

export const NOTIF_CATEGORIES = [
  "economy",
  "progression",
  "liveops",
  "social",
  "monetization",
  "system",
] as const;
export type NotifCategory = (typeof NOTIF_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<string, string> = {
  economy: "Economy",
  progression: "Progression",
  liveops: "LiveOps",
  social: "Social",
  monetization: "Monetization",
  system: "System",
};

export type CopyVariant = {
  variant: string;
  label: string | null;
  title: string;
  body: string;
  cta: string;
  tone: string;
};

export type CatalogItem = {
  id: string;
  name: string;
  category: NotifCategory;
  channel: string;
  push: boolean;
  inbox: boolean;
  priority: "P0" | "P1" | "P2";
  deeplink: string;
  trigger: string;
  source: string | null;
  variables: string[];
  expiring: boolean;
  cap_exempt: boolean;
  daily: boolean;
  variants: CopyVariant[];
  campaignable: boolean;
};

export type LintIssue = { code: string; level: "error" | "info"; message: string };

export type TemplateStatus = "draft" | "review" | "approved" | "archived";

export type NotifTemplate = {
  id: string;
  nt: string;
  variant: string;
  locale: "en" | "ar";
  version: number;
  title: string;
  body: string;
  cta: string;
  image_url: string | null;
  tone: string | null;
  status: TemplateStatus;
  approved_at: string | null;
  /** Drafter's staff id (BF61: the same login can't approve its own template). */
  created_by?: string | null;
  created_at: string;
  lint: LintIssue[];
};

export type CampaignStatus =
  | "draft"
  | "in_review"
  | "scheduled"
  | "running"
  | "paused"
  | "completed"
  | "cancelled";

export type CampaignSchedule = {
  mode: "once" | "recurring";
  local_time: boolean;
  at: string | null;
  day: string | null;
  slot: string | null;
  repeat: "daily" | "weekly" | null;
  weekday: number | null;
  until: string | null;
};

export type CampaignCopy = {
  variant: string;
  title_en: string;
  body_en: string;
  cta_en: string;
  title_ar: string | null;
  body_ar: string | null;
  cta_ar: string | null;
  image_url: string | null;
};

export type Campaign = {
  id: string;
  name: string;
  nt: string;
  category: NotifCategory | null;
  channel: "push" | "inbox";
  copies: CampaignCopy[];
  split_percent: number | null;
  /** BF14: LY-05 test (EX-034 / EX-035) that picks the copy arm; null = none (older rows lack it). */
  exp_id?: string | null;
  holdout_percent: number;
  vars: Record<string, string>;
  deeplink: string | null;
  segment_id: string;
  schedule: CampaignSchedule;
  status: CampaignStatus;
  audience_size: number | null;
  approvals_needed: number;
  approvals: { by: string; role: number; at: string; comment: string | null }[];
  /** Drafter's staff id (BF61: the same login can't approve its own campaign). */
  created_by?: string | null;
  review_comment: string | null;
  pause_reason: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
  /** getCampaign only. */
  lint?: LintIssue[];
  audience?: number | null;
};

export type CampaignBody = {
  name: string;
  nt: string;
  variants: string[];
  split_percent: number | null;
  /** BF14: an LY-05 campaign test; replaces split_percent (needs the test's two variants). */
  exp_id: string | null;
  holdout_percent: number;
  vars: Record<string, string>;
  deeplink: string | null;
  segment_id: string;
  schedule: CampaignSchedule;
};

/** BF14: a campaign test from the game's experiment registry (`ab` config). */
export type CampaignExperiment = {
  exp_id: string;
  /** The NT the test runs on (AB Testing #19: EX-034 NT-010, EX-035 NT-023). */
  nt: string;
  /** False until the experiment is created in the registry. */
  in_registry: boolean;
  name: string | null;
  layer: string | null;
  state: string | null;
  traffic_bp: number | null;
  control: string | null;
  variants: { id: string; control: boolean; weight_bp: number }[];
};

export type CapsPreview = {
  segment_id: string;
  audience: number | null;
  avg_pushes_per_day: number | null;
  caps: { daily: number; weekly: number; fatigued: number; overlap: number };
  quiet_hours: { start: string; end: string };
};

export type Segment = {
  id: string;
  name: string;
  logic: string;
  source: string;
  refresh: string;
  example: string;
  available: boolean;
  missing: string | null;
  players: number | null;
  refresh_status?: {
    state: "live" | "warehouse" | "not_connected";
    source: "server" | "none" | "fixture";
    refreshed_at: string | null;
  };
};

export type SegmentRequest = {
  id: string;
  request_id: string;
  name: string;
  logic: string;
  use: string | null;
  reason: string;
  requester_role: number | string;
  mail_result: string | null;
  created_at: string;
  /** Maulik §108 #7 + §109: Requested / In build / Live / Rejected. */
  status?: SegmentRequestStatus;
  segment_id?: string | null;
  status_at?: string | null;
  /** Maulik §109: why ADMIN rejected it. */
  reject_reason?: string | null;
};

export type SegmentRequestStatus = "requested" | "in_build" | "live" | "rejected";

export type TestSendQuota = { limit: number; used: number; remaining: number; resets_at: string | null };

export type OptoutTicker = {
  events: { scope: string; at: string; campaign_id: string | null; nt: string | null; since_push_s: number | null }[];
  last_60m: Record<string, number>;
  last_24h: Record<string, number>;
};

export type MediaStatus = { configured: boolean; bucket_env_set: boolean; max_bytes: number; types: string[] };

/** `segments/:id/preview`: the segment row plus the audience count and up to 20 pseudonymised sample ids. */
export type SegmentPreview = Segment & { count: number | null; sample: string[] };

export type TestDevice = {
  id: string;
  label: string;
  user_id: string;
  devices: { platform: string; app_version: string | null; last_seen_at: string | null }[];
};

export type TestSendResult = {
  payload: unknown;
  results: { device_id: string; label: string; outcome: string; reason: string | null; send_id: string | null }[];
  transport_live: boolean;
};

export type KillSwitchState = {
  version: number;
  global_enabled: boolean;
  categories: { category: NotifCategory; enabled: boolean; sends_today: number }[];
  campaigns_paused?: number;
};

export type MonitorRow = Campaign & {
  sent: number;
  delivered: number;
  opened: number;
  errors: number;
  error_rate: number;
  opt_outs: number;
  /** Share of opt-out events within the opt-out window (`Monitor.opt_out_window_h`) of this campaign's push. */
  opt_out_events_window?: number | null;
  /** Ashish row 13: over `threshold` failed in the window, once `min_sends` went out in it, the campaign auto-pauses. */
  error_spike?: { window_min: number; sent: number; errors: number; error_rate: number; threshold: number | null; min_sends?: number };
  uninstall_guard: number | null;
};

export type Monitor = {
  campaigns: MonitorRow[];
  /** `notif_guardrails.opt_out_window_h`: hours after a push an opt-out counts against the campaign (24 h, §103 #4). */
  opt_out_window_h?: number;
  per_minute: { minute: string; sent: number }[];
  queue: { waiting: number; delayed: number; dead: number };
  batch_size: number;
  transport_live: boolean;
};

export type ScheduleItem = { date: string; label: string; kind: string; ref?: string };

export type CalendarMonth = {
  month: string;
  items: ScheduleItem[];
  ramadan: { from: string; to: string; geos: string[] } | null;
  freeze_windows: { id: string; label: string; from: string; to: string }[];
};

export type Guardrails = {
  guardrails: {
    version: number;
    daily_cap: number;
    weekly_cap: number;
    weekly_cap_fatigued: number;
    weekly_cap_overlap: number;
    quiet_hours: { start: string; end: string };
    /** Opt-out window in hours (default 24). */
    opt_out_window_h?: number;
    /** ADM-25 error spike (row 13): %, window minutes, minimum sends in the window. */
    error_spike_fail_pct?: number;
    error_spike_window_min?: number;
    error_spike_min_sends?: number;
  };
  calendar_windows: CalendarMonth["ramadan"] extends infer R
    ? { version: number; ramadan: R; freeze_windows: CalendarMonth["freeze_windows"] }
    : never;
  kill_switch: { global_enabled: boolean; categories: Record<string, boolean> };
  fixed_rules: {
    ramadan_window: { start: string; end: string };
    dedupe_hours: { daily: number; other: number };
    priority_slot_hours: number;
    priority: string;
    uninstall_guard: string;
    fallback_tz: string;
  };
};

export type Scorecard = {
  campaign: Campaign;
  variants: {
    variant: string;
    sent: number;
    delivered: number;
    opened: number;
    deep_link: number;
    dismissed: number;
    converted: number | null;
    opt_out?: number;
  }[];
  holdout: number;
  uplift: number | null;
  opt_out: number;
};

export type CategoryHealth = {
  players: number;
  opted_in: number;
  push_on: number;
  fatigued: number;
  quiet_hour_violations_30d: number;
  categories: { category: NotifCategory; opt_in: number; opt_out: number; suppressed_optout_30d: number; suppressed_optout_weekly?: number[] }[];
  trend_weeks_from?: string;
};

export const STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "Draft",
  in_review: "In review",
  scheduled: "Scheduled",
  running: "Running",
  paused: "Paused",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Campaign states the game still lets change (Scheduler: cancel; reschedule also skips `running`). */
export const CANCELLABLE: CampaignStatus[] = ["draft", "in_review", "scheduled", "running", "paused"];
export const RESCHEDULABLE: CampaignStatus[] = ["draft", "in_review", "scheduled", "paused"];

/** One line for a campaign's send window ("2026-10-28 at 19:00 local time", "Every Mon at 18:00 …"). */
export function scheduleText(s: CampaignSchedule): string {
  const where = s.local_time ? "player local time" : "Riyadh time";
  if (s.mode === "once") return s.local_time ? `${s.day ?? "?"} at ${s.slot ?? "?"} ${where}` : formatPushDate(s.at);
  const when = s.repeat === "weekly" ? `Every ${WEEKDAYS[(s.weekday ?? 1) - 1]}` : "Daily";
  return `${when} at ${s.slot ?? "?"} ${where}${s.until ? ` until ${s.until}` : ""}`;
}

/** ADM-22b send-window line: the schedule text plus, for local-time sends, the NT-010 per-geo shift (reply #20). */
export const NT_SEND_WINDOW_SHIFT = "shifted per geo within 10:00–22:30 local (NT-010)";
export function sendWindowText(s: CampaignSchedule): string {
  return s.local_time ? `${scheduleText(s)}, ${NT_SEND_WINDOW_SHIFT}` : scheduleText(s);
}

/** ADM-22a caps-preview footnote (N-04). */
export const CAPS_NOTE_DEFAULT = "One push wins each 4-hour slot by priority: a lower-priority send in the same slot moves to the next one.";
export const CAPS_NOTE_NT021 = "If a drop is the same week, NT-021 is allowed but loses a 4-hour slot collision to NT-010.";

/** Board limits for the linter's length row (GDD Notifications: T ~22, B 44). */
export const LINT_TITLE_MAX = 22;
export const LINT_BODY_MAX = 44;

export type LintTick = { tone: "ok" | "info"; text: string };

/**
 * The five fixed linter rows of the ADM-22b board, derived client-side from the backend's issues
 * (which list failures only) and the copy lengths. A failing row shows no tick (its issue prints below).
 */
export function lintTicks(
  lint: LintIssue[] | undefined,
  copies: { title_en: string; body_en: string; title_ar: string | null; body_ar: string | null }[],
): LintTick[] {
  const has = (...codes: string[]) => (lint ?? []).some((i) => codes.includes(i.code));
  const rows: LintTick[] = [];
  if (!has("urgency")) rows.push({ tone: "ok", text: "No fake urgency" });
  if (!has("variable", "unfilled")) rows.push({ tone: "ok", text: "Variables valid against the catalog" });
  const longest = copies.reduce(
    (m, c) => ({ t: Math.max(m.t, c.title_en.length), b: Math.max(m.b, c.body_en.length) }),
    { t: 0, b: 0 },
  );
  rows.push({
    tone: longest.t <= LINT_TITLE_MAX && longest.b <= LINT_BODY_MAX ? "ok" : "info",
    text: `Length: title ~${LINT_TITLE_MAX} · body ${LINT_BODY_MAX} (now ${longest.t} · ${longest.b})`,
  });
  const arFilled = copies.length > 0 && copies.every((c) => c.title_ar?.trim() && c.body_ar?.trim());
  rows.push({ tone: arFilled ? "ok" : "info", text: arFilled ? "Arabic filled" : "Arabic optional · English shown until filled" });
  if (!has("variable")) rows.push({ tone: "ok", text: "Bound to the NT catalog" });
  return rows;
}

const VAR_RE = /\{([a-z_][a-z0-9_]*)\}/g;
const varsOf = (...texts: (string | null | undefined)[]) =>
  new Set(texts.flatMap((t) => [...(t ?? "").matchAll(VAR_RE)].map((m) => m[1])));

/**
 * ADM-22b "AR/EN parity" linter line (GDD Review row; reply #19). Client-side: Arabic filled for every variant and the
 * same {variables} in both languages. Arabic is optional in Phase 1, so a gap is an info line, never an error.
 */
export function parityTick(
  copies: { title_en: string; body_en: string; cta_en: string; title_ar: string | null; body_ar: string | null; cta_ar: string | null }[],
): LintTick {
  const filled = copies.length > 0 && copies.every((c) => c.title_ar?.trim() && c.body_ar?.trim());
  if (!filled) return { tone: "info", text: "AR/EN parity: Arabic not filled · English shown until it is" };
  const bad = copies.filter((c) => {
    const en = varsOf(c.title_en, c.body_en, c.cta_en);
    const ar = varsOf(c.title_ar, c.body_ar, c.cta_ar);
    return en.size !== ar.size || [...en].some((v) => !ar.has(v));
  });
  return bad.length
    ? { tone: "info", text: "AR/EN parity: the {variables} differ between English and Arabic" }
    : { tone: "ok", text: "AR/EN parity: same {variables} in both languages" };
}

/** Rank names (Rank Algorithm #1). They are Arabic already, so they are never translated (Notifications NT-008, NT-034). */
export const RANK_NAMES = ["Salik", "Saqr", "Fursan", "Ameer", "Malik", "Sultan X"] as const;
/** `term` as a whole word (spaces match any run of spaces); `flags` "i" for the English side. */
const termRe = (term: string, flags = "") => new RegExp(`(^|[^A-Za-z])${term.replace(/ /g, "\\s+")}(?![A-Za-z])`, flags);

/**
 * ADM-22b AR/EN parity, term rules (Ashish row 35): a rank name in the English copy appears in the Arabic copy
 * written the same way (never translated), and "VIP" stays in Latin script in the Arabic text. Client-side info
 * lines like the parity line; checked only once Arabic is filled (Arabic is optional in Phase 1).
 */
export function arTermTicks(
  copies: { title_en: string; body_en: string; cta_en: string; title_ar: string | null; body_ar: string | null; cta_ar: string | null }[],
): LintTick[] {
  const filled = copies.length > 0 && copies.every((c) => c.title_ar?.trim() && c.body_ar?.trim());
  if (!filled) return [];
  const missing = (term: string) =>
    copies.some((c) => {
      const en = [c.title_en, c.body_en, c.cta_en].join("\n");
      const ar = [c.title_ar, c.body_ar, c.cta_ar].join("\n");
      return termRe(term, "i").test(en) && !termRe(term).test(ar);
    });
  const ranks = RANK_NAMES.filter(missing);
  const vip = missing("VIP");
  return [
    ranks.length
      ? { tone: "info", text: `Rank names: write ${ranks.join(", ")} the same in Arabic (never translated)` }
      : { tone: "ok", text: "Rank names the same in both languages" },
    vip
      ? { tone: "info", text: "VIP: keep \"VIP\" in Latin script in the Arabic text" }
      : { tone: "ok", text: "VIP in Latin script in Arabic" },
  ];
}

export type CopyDiffRow = { field: string; before: string | null; now: string; changed: boolean };

/** ADM-22b Diff view rows: one campaign copy against a reference copy (title / body / button, EN then AR). */
export function diffCopy(
  copy: { title_en: string; body_en: string; cta_en: string; title_ar: string | null; body_ar: string | null; cta_ar: string | null },
  ref: { en?: { title: string; body: string; cta: string } | null; ar?: { title: string; body: string; cta: string } | null },
): CopyDiffRow[] {
  const row = (field: string, before: string | null | undefined, now: string | null): CopyDiffRow | null =>
    now == null && before == null ? null : { field, before: before ?? null, now: now ?? "", changed: (before ?? "") !== (now ?? "") };
  return [
    row("Title (EN)", ref.en?.title, copy.title_en),
    row("Body (EN)", ref.en?.body, copy.body_en),
    row("Button (EN)", ref.en?.cta, copy.cta_en),
    row("Title (AR)", ref.ar?.title, copy.title_ar),
    row("Body (AR)", ref.ar?.body, copy.body_ar),
    row("Button (AR)", ref.ar?.cta, copy.cta_ar),
  ].filter((r): r is CopyDiffRow => r !== null);
}

/** "12.5%" for a 0–1 share; "—" when unknown. */
export const pct = (value: number | null | undefined, digits = 1) =>
  value == null || Number.isNaN(value) ? "—" : `${(value * 100).toFixed(digits)}%`;

/** a / b as a percentage string. */
export const ratio = (a: number, b: number) => (b > 0 ? pct(a / b) : "—");

/** `{name}` placeholders filled from `vars` (unknown ones stay as they are). */
export const fillVars = (text: string, vars: Record<string, string>) =>
  text.replace(/\{([a-z_][a-z0-9_]*)\}/g, (m, k: string) => vars[k] || m);

/** The game's error body: `{ message, code, issues }`. */
export const gameError = (error: unknown): string => {
  const data = (error as { response?: { data?: { message?: unknown; code?: string; issues?: LintIssue[] } } })
    ?.response?.data;
  if (data?.issues?.length) return data.issues.map((i) => i.message).join(" · ");
  const m = data?.message;
  if (Array.isArray(m)) return String(m[0]);
  if (typeof m === "string" && m) return m;
  if (data?.code) return data.code;
  return (error as Error)?.message || "Request failed";
};
