import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import ReasonDialog from "../../components/ui/ReasonDialog";
import ExpPage, { SectionTitle, StubNote } from "../../features/experiments/components/ExpParts";
import { sortExperiments, tierLabel } from "../../features/experiments/experiments.logic";
import { AB_LISTED_ONLY, AUTOSTOP_RULES } from "../../features/experiments/experiments.type";
import {
  armAb,
  fetchAbAutostopRules,
  updateAbAutostopRule,
  type AbAutostopRule,
} from "../../features/experiments/governance";
import { apiError } from "../../features/push-notification/push-notification.type";
import { fmtRiyadh, httpStatus } from "../../features/game-config/datetime";
import { useExperimentsData } from "../../features/experiments/useExperimentsData";
import { StaffRole } from "../../lib/access/permissions";
import type { RootState } from "../../store/store";

type Edit = { threshold: string; action: string };
type Pending =
  | { kind: "rule"; rule: AbAutostopRule; next: Edit }
  | { kind: "arm"; expId: string; armed: boolean }
  | null;

const without = (m: Record<string, Edit>, id: string) =>
  Object.fromEntries(Object.entries(m).filter(([k]) => k !== id));

/**
 * ADM-34 Auto-stop: the GDD Guardrails and Auto-Stop sheet, stored by the game
 * (`ab_autostop_rules`, §65 M2). A10: every test is armed by default; Low and
 * Medium can be switched off per test, High is always armed. Only ADMIN edits
 * thresholds (reply note 30); the game still allows LIVE_OPS / DESIGN / LEAD
 * until NEW-12 moves the server rule. Edits go to the audit log with the reason.
 */
const ExpAutostop = () => {
  const data = useExperimentsData();
  const isAdmin = useSelector((state: RootState) => state.user.data?.role) === StaffRole.ADMIN;
  const [rules, setRules] = useState<AbAutostopRule[] | null>(null);
  const [editing, setEditing] = useState<Record<string, Edit>>({});
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);

  const loadRules = useCallback(async () => {
    try {
      setRules((await fetchAbAutostopRules()).data.data);
    } catch {
      setRules(null);
    }
  }, []);

  useEffect(() => {
    // Fetches from the game API; state is set after the await.
    void loadRules();
  }, [loadRules]);

  const confirm = async (reason: string) => {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === "rule") {
        await updateAbAutostopRule(pending.rule.rule_id, pending.next.threshold, pending.next.action, reason);
        setEditing((m) => without(m, pending.rule.rule_id));
        toast.success(`${pending.rule.metric} saved`);
        await loadRules();
      } else {
        await armAb(pending.expId, pending.armed, reason);
        toast.success(`${pending.expId} auto-stop ${pending.armed ? "armed" : "off"}`);
        await data.reloadGov();
      }
      setPending(null);
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const field = (r: AbAutostopRule, e: Edit, key: keyof Edit, max: number) => (
    <TextField
      size="small"
      value={e[key]}
      onChange={(ev) => setEditing((m) => ({ ...m, [r.rule_id]: { ...e, [key]: ev.target.value } }))}
      slotProps={{ htmlInput: { maxLength: max, "aria-label": `${r.metric} ${key}` } }}
    />
  );

  return (
    <ExpPage
      data={data}
      title="Auto-stop rules"
      subtitle="Defaults from the GDD Auto-Stop sheet, checked hourly or daily. ADMIN can edit thresholds; every change is audit-logged."
    >
      {(ab) => (
        <>
          <Paper className="p-4 overflow-x-auto">
            <SectionTitle>Auto-stop rules</SectionTitle>
            <table className="w-full text-sm" aria-label="Auto-stop rules">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-4">Metric</th>
                  <th className="py-1 pr-4">Threshold</th>
                  <th className="py-1 pr-4">Check</th>
                  <th className="py-1 pr-4">Action</th>
                  <th className="py-1 pr-4">Owner</th>
                  <th className="py-1 pr-4">Changed</th>
                  <th className="py-1" />
                </tr>
              </thead>
              <tbody>
                {(rules ?? []).map((r) => {
                  const e = editing[r.rule_id];
                  return (
                    <tr key={r.rule_id} className="border-t border-slate-100 align-top">
                      <td className="py-2 pr-4 font-semibold">{r.metric}</td>
                      <td className="py-2 pr-4">{e ? field(r, e, "threshold", 120) : r.threshold}</td>
                      <td className="py-2 pr-4">{r.frequency}</td>
                      <td className="py-2 pr-4">{e ? field(r, e, "action", 80) : r.action}</td>
                      <td className="py-2 pr-4">{r.owner}</td>
                      <td className="py-2 pr-4 text-slate-500">
                        {r.updated_at ? fmtRiyadh(r.updated_at) : "GDD default"}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        {e ? (
                          <>
                            <Button
                              size="small"
                              variant="contained"
                              disabled={!e.threshold.trim() || !e.action.trim()}
                              onClick={() =>
                                setPending({
                                  kind: "rule",
                                  rule: r,
                                  next: { threshold: e.threshold.trim(), action: e.action.trim() },
                                })
                              }
                            >
                              Save
                            </Button>
                            <Button size="small" onClick={() => setEditing((m) => without(m, r.rule_id))}>
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="small"
                            disabled={!isAdmin}
                            onClick={() =>
                              setEditing((m) => ({ ...m, [r.rule_id]: { threshold: r.threshold, action: r.action } }))
                            }
                          >
                            Edit
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {rules === null &&
                  AUTOSTOP_RULES.map((r) => (
                    <tr key={r.metric} className="border-t border-slate-100">
                      <td className="py-2 pr-4 font-semibold">{r.metric}</td>
                      <td className="py-2 pr-4">{r.threshold}</td>
                      <td className="py-2 pr-4">{r.check}</td>
                      <td className="py-2 pr-4">{r.action}</td>
                      <td className="py-2 pr-4">{r.owner}</td>
                      <td className="py-2 pr-4 text-slate-500">GDD default</td>
                      <td />
                    </tr>
                  ))}
              </tbody>
            </table>
            {rules === null && (
              <Alert severity="warning" className="mt-3">
                The stored rules could not be loaded; the GDD defaults are shown read-only.
              </Alert>
            )}
            <div className="mt-3">
              <StubNote>
                The thresholds are stored; the hourly and daily checks that act on them need the metric pipeline
                (BigQuery) and are not running yet.
              </StubNote>
            </div>
          </Paper>
          <Paper className="p-4">
            <SectionTitle>Armed per experiment</SectionTitle>
            <table className="w-full text-sm" aria-label="Armed per experiment">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-4">Experiment</th>
                  <th className="py-1 pr-4">Tier</th>
                  <th className="py-1">Auto-stop</th>
                </tr>
              </thead>
              <tbody>
                {sortExperiments(ab.experiments.filter((e) => !AB_LISTED_ONLY.has(e.exp_id))).map((e) => {
                  const armed = data.govOf(e.exp_id)?.autostop_armed ?? true;
                  const alwaysArmed = e.risk_tier !== "low" && e.risk_tier !== "medium";
                  return (
                    <tr key={e.exp_id} className="border-t border-slate-100">
                      <td className="py-1 pr-4 font-semibold">{e.exp_id}</td>
                      <td className="py-1 pr-4">{tierLabel(e.risk_tier)}</td>
                      <td className="py-1">
                        <Switch
                          checked={armed}
                          disabled={!data.canEdit || !data.gov || (alwaysArmed && armed)}
                          size="small"
                          onChange={(ev) => setPending({ kind: "arm", expId: e.exp_id, armed: ev.target.checked })}
                          slotProps={{ input: { "aria-label": `${e.exp_id} auto-stop` } }}
                        />
                        <span className="font-semibold">
                          {e.risk_tier === "high" ? "Always armed" : armed ? "Armed" : "Off"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-sm text-slate-600 mt-2">
              Every test is armed by default. Low and Medium can be switched off per test; High is always armed.
            </p>
          </Paper>
          <ReasonDialog
        reasonRequired
            open={!!pending}
            busy={busy}
            title={
              pending?.kind === "rule"
                ? `Change ${pending.rule.metric}`
                : pending?.kind === "arm"
                  ? `${pending.armed ? "Arm" : "Switch off"} auto-stop for ${pending.expId}`
                  : ""
            }
            confirmLabel="Save"
            onClose={() => setPending(null)}
            onConfirm={(reason) => void confirm(reason)}
          >
            {pending?.kind === "rule" && (
              <p className="text-sm">
                Threshold: {pending.rule.threshold} → {pending.next.threshold}. Action: {pending.rule.action} →{" "}
                {pending.next.action}.
              </p>
            )}
          </ReasonDialog>
        </>
      )}
    </ExpPage>
  );
};

export default ExpAutostop;
