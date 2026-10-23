import type { PopupItem } from "./game-config.type";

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

/** Next free permanent id: POP-001, POP-002 … (ids are never reused). */
export const nextPopupId = (items: PopupItem[]) => {
  const max = items.reduce((m, i) => Math.max(m, Number(i.id.slice(4)) || 0), 0);
  return `POP-${String(max + 1).padStart(3, "0")}`;
};

/** A new popup starts off, for every Captain, a week from now, with the default caps. */
export const newPopup = (items: PopupItem[], now = Date.now()): PopupItem => ({
  id: nextPopupId(items),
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
