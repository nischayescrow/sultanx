import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import type { RootState } from "../../store/store";
import { STAFF_ROLE_KEYS } from "../../lib/access/permissions";
import { apiError } from "../push-notification/push-notification.type";
import { httpStatus } from "../game-config/datetime";
import {
  fetchGameConfigKey,
  fetchGameConfigVersion,
} from "../game-config/services/game-config.service";
import type {
  ConfigKeyDetail,
  ConfigVersionRow,
  SeasonCalendarConfig,
} from "../game-config/game-config.type";
import { fetchCatalogItems, fetchServerNow } from "./services/battle-pass.service";
import { clockOffset, serverTime } from "./battle-pass.logic";
import type { BattlePassesConfig, CatalogItem } from "./battle-pass.type";
import { canGiveLeadApproval } from "../game-config/approval";
import { pickSeedDraft, staleDraftMessage } from "../game-config/draftBase";

export const BATTLE_PASSES_KEY = "battle_passes";

/**
 * The `battle_passes` key for the ADM-40 pages: the live version, the newest
 * draft that is ahead of it (edits build on it), the Season calendar (for the
 * Season column) and the item catalog (names, rarity, checks).
 */
export function useBattlePassData() {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [detail, setDetail] = useState<ConfigKeyDetail<BattlePassesConfig> | null>(null);
  const [draft, setDraft] = useState<{ row: ConfigVersionRow; payload: BattlePassesConfig } | null>(null);
  const [seasons, setSeasons] = useState<SeasonCalendarConfig["seasons"]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  /** Server minus browser clock (ms); 0 until the admin server's time is fetched (or if that fails). */
  const [offset, setOffset] = useState(0);

  const load = async () => {
    try {
      const res = await fetchGameConfigKey<BattlePassesConfig>(BATTLE_PASSES_KEY);
      const data = res.data.data;
      const { seed: row, stale } = pickSeedDraft(data.versions, data.active.version);
      if (stale) toast(staleDraftMessage(stale, data.active.version), { duration: 10000 });
      const ahead = row
        ? (await fetchGameConfigVersion<BattlePassesConfig>(BATTLE_PASSES_KEY, row.version)).data.data.payload
        : null;
      setDetail(data);
      setDraft(row && ahead ? { row, payload: ahead } : null);
      setLoaded(true);
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  };

  const loadExtras = async () => {
    try {
      const res = await fetchGameConfigKey<SeasonCalendarConfig>("season_calendar");
      setSeasons(res.data.data.active.payload.seasons ?? []);
    } catch {
      setSeasons([]);
    }
    try {
      const res = await fetchCatalogItems();
      setCatalog(res.data.data);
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

  return {
    loaded,
    detail,
    active: detail?.active.payload ?? null,
    draft,
    /** What the pages show and edit: the draft ahead of the live version, else the live one. */
    working: draft?.payload ?? detail?.active.payload ?? null,
    seasons,
    catalog: catalogMap,
    catalogLoaded: catalog.length > 0,
    canEdit,
    canApprove,
    serverNow,
    reload: load,
  };
}
