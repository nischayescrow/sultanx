import { ROLE_LABEL } from "../../lib/access/role-labels";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import type { RootState } from "../../store/store";
import { STAFF_ROLE_KEYS } from "../../lib/access/permissions";
import { apiError } from "../push-notification/push-notification.type";
import { httpStatus } from "../game-config/datetime";
import {
  createGameConfigDraft,
  fetchGameConfigKey,
  fetchGameConfigVersion,
  fetchStoreDeals,
} from "../game-config/services/game-config.service";
import type {
  ConfigKeyDetail,
  ConfigVersionRow,
} from "../game-config/game-config.type";
import { fetchCatalogItems } from "../battle-pass/services/battle-pass.service";
import type { CatalogItem } from "../battle-pass/battle-pass.type";
import {
  STORE_KEY,
  type StoreDealsConfig,
  type StoreDealsOverview,
} from "./deals.type";
import { canGiveLeadApproval } from "../game-config/approval";
import { pickSeedDraft, staleDraftMessage } from "../game-config/draftBase";

/**
 * ADM-12 data: the `store` key (live + the newest draft ahead of it), what the
 * game discounts now, and the item catalog for the picker. Every change is a
 * draft of the whole `store` payload; deal changes need LEAD approval.
 */
export function useDealsData() {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [detail, setDetail] =
    useState<ConfigKeyDetail<StoreDealsConfig> | null>(null);
  const [draft, setDraft] = useState<{
    row: ConfigVersionRow;
    payload: StoreDealsConfig;
  } | null>(null);
  const [overview, setOverview] = useState<StoreDealsOverview | null>(null);
  const [overviewFailed, setOverviewFailed] = useState(false);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = (await fetchGameConfigKey<StoreDealsConfig>(STORE_KEY)).data
        .data;
      const { seed: row, stale } = pickSeedDraft(data.versions, data.active.version);
      if (stale) toast(staleDraftMessage(stale, data.active.version), { duration: 10000 });
      const ahead = row
        ? (
            await fetchGameConfigVersion<StoreDealsConfig>(
              STORE_KEY,
              row.version,
            )
          ).data.data.payload
        : null;
      setDetail(data);
      setDraft(row && ahead ? { row, payload: ahead } : null);
      setLoaded(true);
    } catch (error) {
      setFailed(true);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
    try {
      setOverview((await fetchStoreDeals()).data.data);
      setOverviewFailed(false);
    } catch {
      setOverviewFailed(true);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      setCatalog((await fetchCatalogItems()).data.data);
    } catch {
      setCatalog([]);
    }
  }, []);

  useEffect(() => {
    // Fetches from the game API; state is set after the awaits, not in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadCatalog();
  }, [load, loadCatalog]);

  const roleKey = STAFF_ROLE_KEYS[role ?? -1];
  const canEdit =
    !!detail &&
    !detail.readOnly &&
    !!roleKey &&
    detail.editors.includes(roleKey);
  // BF61 (Lobby Config #11): only LEAD gives LEAD approvals.
  const canApprove = canGiveLeadApproval(roleKey);
  const catalogMap = useMemo(
    () => new Map(catalog.map((c) => [c.itemCode, c])),
    [catalog],
  );

  /** Saves `next` as a draft of the whole `store` payload; true when stored. */
  const saveDraft = async (
    next: StoreDealsConfig,
    reason: string,
  ): Promise<boolean> => {
    try {
      const res = await createGameConfigDraft(STORE_KEY, next, reason, detail?.active.version);
      const { version, approvalRequired } = res.data.data;
      toast.success(
        approvalRequired
          ? `Draft v${version} saved; ${ROLE_LABEL.lead} signs it off (LEAD approval: ${approvalRequired})`
          : `Draft v${version} saved. Make it live from the bar above`,
      );
      await load();
      return true;
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
      return false;
    }
  };

  return {
    loaded,
    failed,
    detail,
    draft,
    working: draft?.payload ?? detail?.active.payload ?? null,
    overview,
    overviewFailed,
    catalog: catalogMap,
    catalogList: catalog,
    canEdit,
    canApprove,
    saveDraft,
    reload: load,
  };
}

export type DealsData = ReturnType<typeof useDealsData>;
