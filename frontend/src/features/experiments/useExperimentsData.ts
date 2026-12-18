import { ROLE_LABEL } from "../../lib/access/role-labels";
import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import type { RootState } from "../../store/store";
import { STAFF_ROLE_KEYS } from "../../lib/access/permissions";
import { apiError } from "../push-notification/push-notification.type";
import { httpStatus } from "../game-config/datetime";
import {
  createGameConfigDraft,
  fetchAbExposures,
  fetchGameConfigKey,
  fetchGameConfigVersion,
} from "../game-config/services/game-config.service";
import type { ConfigKeyDetail, ConfigVersionRow } from "../game-config/game-config.type";
import { AB_KEY, type AbConfig, type AbExposures } from "./experiments.type";
import {
  AB_ROLES_DEFAULTS,
  AB_ROLES_KEY,
  fetchAbGovernance,
  type AbGovList,
  type AbRoleAction,
  type AbRoles,
} from "./governance";
import { pickSeedDraft, staleDraftMessage } from "../game-config/draftBase";
import { specViewOf } from "./draft-spec";

/**
 * The `ab` key for the Experiments pages (ADM-30…38): the live registry, the
 * newest draft ahead of it (edits build on it), the governance rows (spec,
 * approvals, decision; §65 M2) and what this role may do per `ab_roles`
 * (create / edit / approve / ramp; §65 M1). Every registry change is a draft
 * of the whole payload; DriftGame validates it, checks the role per action
 * and asks LEAD/Admin to approve High-tier changes before they go live.
 */
export function useExperimentsData(withExposures = false) {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [detail, setDetail] = useState<ConfigKeyDetail<AbConfig> | null>(null);
  const [draft, setDraft] = useState<{ row: ConfigVersionRow; payload: AbConfig } | null>(null);
  const [exposures, setExposures] = useState<AbExposures | null>(null);
  const [exposuresFailed, setExposuresFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [gov, setGov] = useState<AbGovList | null>(null);
  const [govFailed, setGovFailed] = useState(false);
  const [roles, setRoles] = useState<AbRoles>(AB_ROLES_DEFAULTS);

  const load = useCallback(async () => {
    try {
      const data = (await fetchGameConfigKey<AbConfig>(AB_KEY)).data.data;
      const { seed: row, stale } = pickSeedDraft(data.versions, data.active.version);
      if (stale) toast(staleDraftMessage(stale, data.active.version), { duration: 10000 });
      const ahead = row ? (await fetchGameConfigVersion<AbConfig>(AB_KEY, row.version)).data.data.payload : null;
      setDetail(data);
      setDraft(row && ahead ? { row, payload: ahead } : null);
      setLoaded(true);
    } catch (error) {
      setFailed(true);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  }, []);

  const loadGov = useCallback(async () => {
    try {
      setGov((await fetchAbGovernance()).data.data);
      setGovFailed(false);
    } catch {
      setGovFailed(true);
    }
    try {
      setRoles((await fetchGameConfigKey<AbRoles>(AB_ROLES_KEY)).data.data.active.payload);
    } catch {
      // Not readable for this role: the GDD default is shown; the game decides.
    }
  }, []);

  const loadExposures = useCallback(async () => {
    try {
      setExposures((await fetchAbExposures()).data.data);
      setExposuresFailed(false);
    } catch {
      setExposuresFailed(true);
    }
  }, []);

  useEffect(() => {
    // Fetches from the game API; state is set after the awaits, not in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadGov();
    if (withExposures) void loadExposures();
  }, [load, loadGov, loadExposures, withExposures]);

  const roleKey = STAFF_ROLE_KEYS[role ?? -1];
  /** `ab_roles` decides per action; the static key editors no longer apply to `ab` (§65 M1). */
  const can = (action: AbRoleAction) => !!detail && !detail.readOnly && !!roleKey && roles[action].includes(roleKey);
  const canEdit = can("edit");
  const canApprove = can("approve");

  /** Saves `next` as a draft of the whole registry; returns true when it was stored. */
  const saveDraft = async (next: AbConfig, reason: string): Promise<boolean> => {
    try {
      const res = await createGameConfigDraft(AB_KEY, next, reason, detail?.active.version);
      const { version, approvalRequired } = res.data.data;
      toast.success(
        approvalRequired
          ? `Draft v${version} saved; it needs ${ROLE_LABEL.lead} approval (${approvalRequired})`
          : `Draft v${version} saved. Make it live from the bar above`,
      );
      await Promise.all([load(), loadGov()]);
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
    active: detail?.active.payload ?? null,
    draft,
    /** What the pages show and edit: the draft ahead of the live version, else the live one. */
    working: draft?.payload ?? detail?.active.payload ?? null,
    exposures,
    exposuresFailed,
    gov,
    govFailed,
    /** Governance row of one registry experiment (null until loaded or when the read failed). */
    govOf: (expId: string) => gov?.experiments.find((e) => e.exp_id === expId) ?? null,
    /**
     * Saved spec, spec gaps and variant names of one test: from its governance
     * row, or, for a test that is only in a draft of `ab`, from `unregistered_specs`.
     */
    specOf: (expId: string) => specViewOf(gov, expId),
    roles,
    can,
    canEdit,
    canApprove,
    canCreate: can("create"),
    canRamp: can("ramp"),
    saveDraft,
    reload: async () => {
      await Promise.all([load(), loadGov()]);
    },
    reloadGov: loadGov,
  };
}

export type ExperimentsData = ReturnType<typeof useExperimentsData>;
