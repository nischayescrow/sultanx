import type { PopupItem, PopupsConfig } from "./game-config.type";
import { fetchGameConfigKey, fetchGameConfigVersion } from "./services/game-config.service";

/** The game's server clock is Asia/Riyadh (UTC+3, no daylight saving). */
const RIYADH_MS = 3 * 3_600_000;

export const toRiyadhInput = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t + RIYADH_MS).toISOString().slice(0, 16);
};

export const fromRiyadhInput = (value: string) => {
  const t = Date.parse(`${value}:00.000Z`);
  return Number.isNaN(t) ? "" : new Date(t - RIYADH_MS).toISOString();
};

/**
 * Every popup id in any saved version of the `popups` key (live, retired or
 * draft). A removed popup's id stays here, so it is never handed out again.
 */
export const fetchUsedPopupIds = async () => {
  const detail = (await fetchGameConfigKey<PopupsConfig>("popups")).data.data;
  const versions = await Promise.all(
    detail.versions.map((row) => fetchGameConfigVersion<PopupsConfig>("popups", row.version)),
  );
  return new Set(versions.flatMap((res) => (res.data.data.payload?.items ?? []).map((i) => i.id)));
};

/** Next free permanent id: POP-001, POP-002 … above every id ever used (ids are never reused). */
export const nextPopupId = (used: Iterable<string>) => {
  let max = 0;
  for (const id of used) max = Math.max(max, Number(id.slice(4)) || 0);
  return `POP-${String(max + 1).padStart(3, "0")}`;
};

/**
 * A new popup starts off, for every Captain, a week from now, with the default
 * caps. `used` is every id the key has ever had (see `fetchUsedPopupIds`).
 */
export const newPopup = (items: PopupItem[], used: Iterable<string>, now = Date.now()): PopupItem => ({
  id: nextPopupId([...used, ...items.map((i) => i.id)]),
  enabled: false,
  target: { kind: "event", ref: "" },
  title: { en: "", ar: null },
  body: { en: "", ar: null },
  cta: { en: "", ar: null },
  art: null,
  window: {
    from: new Date(now).toISOString(),
    to: new Date(now + 7 * 24 * 3_600_000).toISOString(),
  },
  priority: items.length + 1,
  audience: "all",
  platforms: ["android", "ios"],
  min_build: null,
  per_session: 1,
  cooldown_h: 24,
  per_day: null,
  per_window: null,
});
