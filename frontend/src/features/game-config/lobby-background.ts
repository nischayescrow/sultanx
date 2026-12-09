import type {
  LobbyBackgroundConfig,
  LobbyBackgroundDef,
  LobbyBackgroundSchedule,
} from "./game-config.type";
import type { ConfigCheck, ReviewInfo } from "./components/ReviewPanels";
import desertPlaza from "../../assets/images/lobby-bg/lobby_bg_desert_plaza.jpg";
import desertRoad from "../../assets/images/lobby-bg/lobby_bg_desert_road.jpg";
import corniche from "../../assets/images/lobby-bg/lobby_bg_corniche.jpg";
import desertCrown from "../../assets/images/lobby-bg/lobby_bg_desert_crown.jpg";
import nightFalcon from "../../assets/images/lobby-bg/lobby_bg_night_falcon.jpg";

/** DriftGame `LOBBY_BACKGROUND_DEFAULT_KEY`: Desert Plaza, the current Lobby art (Lobby Config #33). */
export const DEFAULT_LOBBY_BACKGROUND = "lobby_bg_desert_plaza";

/**
 * Board thumbnails (middle 16:9 of the art in the build) and the "From the
 * GDD" line of each background (Lobby Config › Lobby Backgrounds). The key
 * list itself comes from the game; a key missing here shows without a picture.
 */
export const LOBBY_BG_ART: Record<string, { thumb: string; source: string }> = {
  lobby_bg_desert_plaza: { thumb: desertPlaza, source: "Current Lobby art" },
  lobby_bg_desert_road: { thumb: desertRoad, source: "Launch map · every launch mode" },
  lobby_bg_corniche: { thumb: corniche, source: "GTM · Corniche cruising" },
  lobby_bg_desert_crown: { thumb: desertCrown, source: "BP1 · Feb 2027" },
  lobby_bg_night_falcon: { thumb: nightFalcon, source: "BP2 · Mar 2027" },
};

/** Review change lines of ADM-51 (Lobby Config #10–11, #35). */
export const LOBBY_BG_REVIEW: ReviewInfo = {
  applies: "Next Lobby visit · never mid-match",
  approval: "One admin, no second approval",
};

/** Board "Rules" panel of ADM-51 (Lobby Config #33–35). */
export const LOBBY_BG_RULES = [
  { label: "Source", text: "Backgrounds in the build only · no upload · a new background needs an app update" },
  { label: "Which shows", text: "A live schedule first; otherwise the manual background" },
  { label: "Schedules", text: "Server clock (Asia/Riyadh) · windows cannot overlap" },
  { label: "Older build", text: "Key not in the build → default (Desert Plaza)" },
  { label: "Layout", text: "Full screen · never flips in RTL · Lobby UI, car and base unchanged" },
] as const;

/** The name of a background key, or the key itself when the build list does not have it. */
export const backgroundName = (key: string, list: readonly LobbyBackgroundDef[]) =>
  list.find((b) => b.key === key)?.name ?? key;

export type ScheduleStatus = "Live" | "Scheduled" | "Ended";

/** [start_at, end_at): Live inside, Scheduled before, Ended after. */
export const scheduleStatus = (s: LobbyBackgroundSchedule, now: number): ScheduleStatus => {
  if (now < Date.parse(s.start_at)) return "Scheduled";
  if (now < Date.parse(s.end_at)) return "Live";
  return "Ended";
};

/** Indexes of schedules that overlap an earlier-starting one (end = next start is fine). */
export const overlappingSchedules = (schedules: readonly LobbyBackgroundSchedule[]): number[] => {
  const order = schedules
    .map((s, index) => ({ s, index }))
    .sort((a, b) => Date.parse(a.s.start_at) - Date.parse(b.s.start_at));
  const bad = new Set<number>();
  for (let i = 1; i < order.length; i++) {
    if (Date.parse(order[i].s.start_at) < Date.parse(order[i - 1].s.end_at)) {
      bad.add(order[i].index);
      bad.add(order[i - 1].index);
    }
  }
  return [...bad].sort((a, b) => a - b);
};

/** Board "Checks" of ADM-51, worked out from the edited value (the game checks again on save). */
export const lobbyBackgroundChecks =
  (list: readonly LobbyBackgroundDef[] | null) =>
  (value: LobbyBackgroundConfig): ConfigCheck[] => {
    const rows = (idx: number[]) => idx.map((i) => `#${i + 1}`).join(", ");
    const inBuild = (key: string) => !list || list.some((b) => b.key === key);
    const notInBuild = value.schedules.flatMap((s, i) => (inBuild(s.key) ? [] : [i]));
    const backwards = value.schedules.flatMap((s, i) =>
      Date.parse(s.start_at) < Date.parse(s.end_at) ? [] : [i],
    );
    const overlap = overlappingSchedules(value.schedules);
    return [
      {
        ok: list ? inBuild(value.manual_key) && notInBuild.length === 0 : null,
        text: "Background is in the build",
        detail: !inBuild(value.manual_key)
          ? "Manual background"
          : notInBuild.length
            ? `Schedule ${rows(notInBuild)}`
            : undefined,
      },
      {
        ok: backwards.length === 0,
        text: "End is after the start",
        detail: backwards.length ? `Schedule ${rows(backwards)}` : undefined,
      },
      {
        ok: overlap.length === 0,
        text: "No overlap with another schedule",
        detail: overlap.length ? `Schedule ${rows(overlap)}` : undefined,
      },
    ];
  };

const HOUR = 3_600_000;

/** A schedule id the game keeps (unique within the key; 1–64 chars). */
const scheduleId = (now: number) => `sch_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * A new schedule starts at the next full hour, or when the last schedule ends
 * if that is later, and runs 7 days (a starting point to edit, not a rule).
 */
export const newSchedule = (
  schedules: readonly LobbyBackgroundSchedule[],
  key: string,
  now = Date.now(),
): LobbyBackgroundSchedule => {
  const nextHour = Math.ceil(now / HOUR) * HOUR;
  const lastEnd = Math.max(0, ...schedules.map((s) => Date.parse(s.end_at)).filter(Number.isFinite));
  const start = Math.max(nextHour, lastEnd);
  return {
    id: scheduleId(Date.now()),
    key,
    start_at: new Date(start).toISOString(),
    end_at: new Date(start + 7 * 24 * HOUR).toISOString(),
  };
};
