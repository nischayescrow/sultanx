import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import type { RootState } from "../../store/store";
import { STAFF_ROLE_KEYS } from "../../lib/access/permissions";
import { apiError } from "../push-notification/push-notification.type";
import { httpStatus } from "../game-config/datetime";
import { fetchGameConfigKey, fetchGameConfigVersion } from "../game-config/services/game-config.service";
import type {
  ConfigKeyDetail,
  ConfigVersionRow,
  PopupsConfig,
  SeasonCalendarConfig,
} from "../game-config/game-config.type";
import { fetchCatalogItems, fetchServerNow } from "../battle-pass/services/battle-pass.service";
import { clockOffset, serverTime } from "../battle-pass/battle-pass.logic";
import type { CatalogItem } from "../battle-pass/battle-pass.type";
import { seasonWindows } from "./live-events.logic";
import type { CalendarWindowsConfig, LiveEventsConfig } from "./live-events.type";
import { canGiveLeadApproval } from "../game-config/approval";
import { pickSeedDraft, staleDraftMessage } from "../game-config/draftBase";

export const LIVE_EVENTS_KEY = "live_events";

/** Reads a config key's live payload; null when it fails (the pages warn). */
const activePayload = async <T>(key: string): Promise<T | null> => {
  try {
    return (await fetchGameConfigKey<T>(key)).data.data.active.payload;
  } catch {
    return null;
  }
};

/**
 * The `live_events` key for ADM-10a / 10b: the live version, the newest draft
 * ahead of it (edits build on it), plus what the calendar and the checks read:
 * Season calendar (ADM-41), the shared live-ops calendar (Ramadan + freeze
 * windows), Lobby popups (ADM-07) and the item catalog.
 */
export function useLiveEventsData() {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [detail, setDetail] = useState<ConfigKeyDetail<LiveEventsConfig> | null>(null);
  const [draft, setDraft] = useState<{ row: ConfigVersionRow; payload: LiveEventsConfig } | null>(null);
  const [seasons, setSeasons] = useState<SeasonCalendarConfig["seasons"] | null>(null);
  const [calendar, setCalendar] = useState<CalendarWindowsConfig | null>(null);
  const [popups, setPopups] = useState<PopupsConfig | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  /** Server minus browser clock (ms); 0 until the admin server's time is fetched (or if that fails). */
  const [offset, setOffset] = useState(0);

  const load = async () => {
    try {
      const res = await fetchGameConfigKey<LiveEventsConfig>(LIVE_EVENTS_KEY);
      const data = res.data.data;
      const { seed: row, stale } = pickSeedDraft(data.versions, data.active.version);
      if (stale) toast(staleDraftMessage(stale, data.active.version), { duration: 10000 });
      const ahead = row
        ? (await fetchGameConfigVersion<LiveEventsConfig>(LIVE_EVENTS_KEY, row.version)).data.data.payload
        : null;
      setDetail(data);
      setDraft(row && ahead ? { row, payload: ahead } : null);
      setLoaded(true);
    } catch (error) {
      setFailed(true);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  };

  const loadExtras = async () => {
    const [season, windows, lobbyPopups] = await Promise.all([
      activePayload<SeasonCalendarConfig>("season_calendar"),
      activePayload<CalendarWindowsConfig>("calendar_windows"),
      activePayload<PopupsConfig>("popups"),
    ]);
    setSeasons(season?.seasons ?? []);
    setCalendar(windows);
    setPopups(lobbyPopups);
    try {
      setCatalog((await fetchCatalogItems()).data.data);
    } catch {
      setCatalog([]);
    }
  };

  const loadClock = async () => {
    try {
      const sent = Date.now();
      const res = await fetchServerNow();
      setOffset(clockOffset(res.data.data, sent, Date.now()));
    } catch {
      setOffset(0);
    }
  };

  useEffect(() => {
    // Fetches from the game API; state is set after the awaits, not in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadExtras();
    void loadClock();
  }, []);

  /** The admin server's current time (fetched once, kept as an offset from the browser clock). */
  const serverNow = useCallback(() => serverTime(offset), [offset]);

  const roleKey = STAFF_ROLE_KEYS[role ?? -1];
  const canEdit = !!detail && !detail.readOnly && !!roleKey && detail.editors.includes(roleKey);
  // BF61 (Lobby Config #11): only LEAD gives LEAD approvals.
  const canApprove = canGiveLeadApproval(roleKey);
  const catalogMap = useMemo(() => new Map(catalog.map((c) => [c.itemCode, c])), [catalog]);
  const windows = useMemo(() => seasonWindows(seasons ?? []), [seasons]);

  return {
    loaded,
    failed,
    detail,
    active: detail?.active.payload ?? null,
    draft,
    /** What the pages show and edit: the draft ahead of the live version, else the live one. */
    working: draft?.payload ?? detail?.active.payload ?? null,
    windows,
    seasonsLoaded: seasons !== null,
    calendar,
    popups,
    catalog: catalogMap,
    catalogLoaded: catalog.length > 0,
    canEdit,
    canApprove,
    serverNow,
    reload: load,
  };
}

export type LiveEventsData = ReturnType<typeof useLiveEventsData>;
