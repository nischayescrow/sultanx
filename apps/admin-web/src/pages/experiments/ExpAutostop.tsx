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

/** The GDD default of a stored rule (for "Reset to GDD default"). */
const gddDefault = (r: AbAutostopRule) => AUTOSTOP_RULES.find((d) => d.metric === r.metric);

/**
 * ADM-34 Auto-stop: the GDD Guardrails and Auto-Stop sheet, stored by the game
 * (`ab_autostop_rules`, §65 M2). A10: every test is armed by default; Low and
 * Medium can be switched off per test, High is always armed. Only ADMIN edits
 * thresholds (reply note 30, NEW-12): the BFF route is ADMIN-only too. Edits go
 * to the audit log with the reason.
 */
const ExpAutostop = () => {
  const data = useExperimentsData();
  const isAdmin = useSelector((state: RootState) => state.user.data?.role) === StaffRole.ADMIN;
  const [rules, setRules] = useState<AbAutostopRule[] | null>(null);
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
        await updateAbAutostopRule(
          pending.rule.rule_id,
          pending.next.threshold.trim(),
          pending.next.action.trim(),
          reason,
        );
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

  /** QA-013: edit one rule at a time in the dialog (Threshold, Action and the reason together). */
  // The fields wrap (multiline) but a rule is one line: Enter or a pasted line break becomes a space.
  const setNext = (key: keyof Edit, v: string) =>
    setPending((p) =>
      p?.kind === "rule" ? { ...p, next: { ...p.next, [key]: v.replace(/[ \t]*\r?\n[ \t]*/g, " ") } } : p,
    );
  const ruleEdit = pending?.kind === "rule" ? pending : null;
  const ruleDefault = ruleEdit ? gddDefault(ruleEdit.rule) : undefined;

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
                  return (
                    <tr key={r.rule_id} className="border-t border-slate-100 align-top">
                      <td className="py-2 pr-4 font-semibold">{r.metric}</td>
                      <td className="py-2 pr-4">{r.threshold}</td>
                      <td className="py-2 pr-4">{r.frequency}</td>
                      <td className="py-2 pr-4">{r.action}</td>
                      <td className="py-2 pr-4">{r.owner}</td>
                      <td className="py-2 pr-4 text-slate-500">
                        {r.updated_at ? fmtRiyadh(r.updated_at) : "GDD default"}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <Button
                          size="small"
                          disabled={!isAdmin}
                          onClick={() =>
                            setPending({ kind: "rule", rule: r, next: { threshold: r.threshold, action: r.action } })
                          }
                        >
                          Edit
                        </Button>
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
            confirmDisabled={
              !!ruleEdit &&
              (!ruleEdit.next.threshold.trim() ||
                !ruleEdit.next.action.trim() ||
                (ruleEdit.next.threshold.trim() === ruleEdit.rule.threshold &&
                  ruleEdit.next.action.trim() === ruleEdit.rule.action))
            }
            title={
              pending?.kind === "rule"
                ? `Edit auto-stop rule · ${pending.rule.metric}`
                : pending?.kind === "arm"
                  ? `${pending.armed ? "Arm" : "Switch off"} auto-stop for ${pending.expId}`
                  : ""
            }
            confirmLabel="Save"
            onClose={() => setPending(null)}
            onConfirm={(reason) => void confirm(reason)}
          >
            {ruleEdit && (
              <div className="flex flex-col gap-4">
                <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-y-1 text-sm">
                  <dt className="text-slate-500">Rule</dt>
                  <dd>{ruleEdit.rule.rule_id}</dd>
                  <dt className="text-slate-500">Check</dt>
                  <dd>{ruleEdit.rule.frequency}</dd>
                  <dt className="text-slate-500">Owner</dt>
                  <dd>{ruleEdit.rule.owner}</dd>
                  <dt className="text-slate-500">Changed</dt>
                  <dd>{ruleEdit.rule.updated_at ? fmtRiyadh(ruleEdit.rule.updated_at) : "GDD default"}</dd>
                </dl>
                <TextField
                  label="Threshold"
                  value={ruleEdit.next.threshold}
                  onChange={(ev) => setNext("threshold", ev.target.value)}
                  multiline
                  fullWidth
                  slotProps={{ htmlInput: { maxLength: 120 } }}
                />
                <TextField
                  label="Action"
                  value={ruleEdit.next.action}
                  onChange={(ev) => setNext("action", ev.target.value)}
                  multiline
                  fullWidth
                  slotProps={{ htmlInput: { maxLength: 80 } }}
                />
                {ruleDefault &&
                  (ruleEdit.next.threshold !== ruleDefault.threshold ||
                    ruleEdit.next.action !== ruleDefault.action) && (
                    <div>
                      <Button
                        size="small"
                        onClick={() => {
                          setNext("threshold", ruleDefault.threshold);
                          setNext("action", ruleDefault.action);
                        }}
                      >
                        Reset to GDD default
                      </Button>
                    </div>
                  )}
              </div>
            )}
          </ReasonDialog>
        </>
      )}
    </ExpPage>
  );
};

export default ExpAutostop;
