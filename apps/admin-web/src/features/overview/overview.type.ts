/** Game `GET /admin/overview` via the admin proxy (ADM-02 Overview · Live status). */
export type OverviewQueueKey =
  | "reports"
  | "anti_cheat"
  | "appeals"
  | "tickets"
  | "campaigns"
  | "experiments"
  | "rest"
  | "coverage";

export type AdminOverview = {
  now: string;
  kpis: {
    modes: { live: number; total: number; codes: string[] };
    maintenance: {
      phase: "none" | "scheduled" | "warning" | "active";
      kind: "scheduled" | "emergency" | null;
      start_at: string | null;
    };
    versions: { msv: number | null; recommended: number | null };
    prosperity: { index: number };
    push: { global_enabled: boolean };
    experiments: { running: number; paused: number };
  };
  queues: { key: OverviewQueueKey; open: number; oldest_at: string | null }[];
};

/** Board rows: name, GDD rule and the page that works the queue. */
export const QUEUE_META: Record<OverviewQueueKey, { name: string; rule: string; to: string }> = {
  reports: { name: "Player reports", rule: "Human review; no auto-ban", to: "/reports" },
  anti_cheat: {
    name: "Anti-cheat flags",
    rule: "Low: review · Medium: void match · High: suspend",
    to: "/anti-cheat",
  },
  appeals: { name: "Ban appeals", rule: "One appeal per suspension", to: "/ban-appeals" },
  tickets: {
    name: "Support tickets",
    rule: "First reply 48 h · 24 h for VIP and payment",
    to: "/support-tickets",
  },
  campaigns: {
    name: "Campaign approvals",
    rule: "Two approvers at 100k+ audience",
    to: "/push-notifications/review",
  },
  experiments: { name: "Experiment reviews", rule: "Approvers by risk tier", to: "/experiments/review" },
  rest: { name: "Rest candidates", rule: "Bottom 15% of category for 2 cycles", to: "/surfacing-retro" },
  coverage: {
    name: "Coverage alarm",
    rule: "Item 21+ days without shared surfacing",
    to: "/surfacing-retro",
  },
};

export const MODE_NAMES: Record<string, string> = {
  training: "Training",
  drift_club: "Drift Club",
  drift_duel: "Drift Duel",
  elimination: "Elimination",
  royal_chase: "Royal Chase",
  dhc_mini: "Dune Hill Climb Mini",
  dhc_long: "Dune Hill Climb Long",
};

/** Fixed weekly cadence (Notifications NT-010 / 026 / 033, Store Design, Surfacing #28), in GST (the GDD unit) with the Riyadh server clock beside it. */
export const CADENCE: { when: string; what: string }[] = [
  { when: "Daily", what: "Souk shelf and Daily Deal refresh" },
  { when: "Monday · after the weekly reset", what: "Weekly payday statement (NT-033)" },
  { when: "Thu 20:00 GST (19:00 Riyadh)", what: "Store drop goes live (NT-010)" },
  { when: "Fri 16:00 GST (15:00 Riyadh)", what: "Surfacing retro (LiveOps Drop Room)" },
  { when: "Fri 17:00 player local time", what: "Crew digest to the Inbox (NT-026)" },
];

/** "3 h", "2 d" from an ISO time to now; "—" when there is none. */
export const ageOf = (iso: string | null, now: string) => {
  if (!iso) return "—";
  const mins = Math.max(0, Math.floor((Date.parse(now) - Date.parse(iso)) / 60000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
};

export const maintenanceLabel = (m: AdminOverview["kpis"]["maintenance"]) =>
  m.phase === "none"
    ? "Off"
    : m.phase === "active"
      ? m.kind === "emergency"
        ? "Emergency on"
        : "On"
      : "Scheduled";

/** Game `GET /admin/overview/live` via the admin proxy (BF34a #1): ADM-03c mode-off preview, ADM-08b "Impact now". */
export type ModeLiveCounts = {
  mode: string;
  in_queue: number;
  matches_forming: number;
  matches_running: number;
  custom_rooms_not_started: number;
  custom_rooms_running: number;
};

export type LiveCounts = {
  /** When the game read the counts (a 15 s snapshot). */
  at: string;
  ttl_s: number;
  modes: ModeLiveCounts[];
  totals: { active_sessions: number; in_queue: number; matches_running: number; open_custom_rooms: number };
};
