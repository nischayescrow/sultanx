import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ReasonDialog from "../../components/ui/ReasonDialog";
import ExpPage, { SectionTitle, StubNote } from "../../features/experiments/components/ExpParts";
import { fetchAbDecisions, logAbDecision, type AbDecision } from "../../features/experiments/governance";
import { apiError } from "../../features/push-notification/push-notification.type";
import { fmtRiyadh, httpStatus } from "../../features/game-config/datetime";
import { useExperimentsData } from "../../features/experiments/useExperimentsData";

/** GDD Decision Log sheet columns (A13 adds Rationale to the board). */
const DECISION_COLUMNS = ["Experiment", "Primary result", "Guardrails", "Decision", "Rationale", "Learnings", "Follow-up", "Decided"];
/** States that have run, so a decision can be logged (`concluded` / `rolled_out` need it first). */
const DECIDABLE = new Set(["approved", "running", "paused", "concluded", "rolled_out"]);

type Form = {
  exp: string;
  decision: AbDecision["decision"];
  results: string;
  guardrailsOk: boolean;
  rationale: string;
  learnings: string;
  followUp: string;
};
const EMPTY: Omit<Form, "exp"> = {
  decision: "ship",
  results: "",
  guardrailsOk: true,
  rationale: "",
  learnings: "",
  followUp: "",
};

/**
 * ADM-37 Decision log (`decision_log`, §65 M2): one entry per experiment,
 * needed before the test can be Concluded or Rolled out. Lift and CI wait on
 * BigQuery, so the primary result is the reviewer's own summary of the
 * exposure counts and SRM check; no number is estimated here.
 */
const ExpDecisions = () => {
  const data = useExperimentsData();
  const [params] = useSearchParams();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AbDecision[] | null>(null);
  const [form, setForm] = useState<Form>({ exp: params.get("id") ?? "", ...EMPTY });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (search: string) => {
    try {
      setRows((await fetchAbDecisions(search)).data.data);
    } catch {
      setRows(null);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(q), 250);
    return () => clearTimeout(t);
  }, [load, q]);

  const open = useMemo(
    () =>
      (data.gov?.experiments ?? []).filter((e) => !e.decision && DECIDABLE.has(e.state)).map((e) => e.exp_id),
    [data.gov],
  );
  const ready =
    !!form.exp && open.includes(form.exp) && form.results.trim().length > 0 && form.rationale.trim().length > 0;

  const save = async (reason: string) => {
    setBusy(true);
    try {
      await logAbDecision(form.exp, {
        decision: form.decision,
        results_summary: form.results.trim(),
        guardrails_ok: form.guardrailsOk,
        rationale: form.rationale.trim(),
        learnings: form.learnings.trim(),
        follow_up_exp_id: form.followUp.trim() || null,
        reason,
      });
      toast.success(`Decision logged for ${form.exp}. It can now be Concluded or Rolled out.`);
      setForm({ exp: "", ...EMPTY });
      setConfirming(false);
      await Promise.all([load(q), data.reloadGov()]);
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <ExpPage data={data} title="Decision log" subtitle="Every concluded test gets an entry before it can close.">
      {() => (
        <>
          <Paper className="p-4 flex flex-col gap-3">
            <SectionTitle>Log a decision</SectionTitle>
            <div className="grid gap-3 md:grid-cols-3">
              <TextField
                select
                size="small"
                label="Experiment"
                value={open.includes(form.exp) ? form.exp : ""}
                onChange={(e) => set("exp", e.target.value)}
                disabled={!data.canEdit || open.length === 0}
                helperText={open.length === 0 ? "No test has run without a decision." : " "}
              >
                {open.map((id) => (
                  <MenuItem key={id} value={id}>
                    {id}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Decision"
                value={form.decision}
                onChange={(e) => set("decision", e.target.value as Form["decision"])}
                disabled={!data.canEdit}
              >
                <MenuItem value="ship">Ship</MenuItem>
                <MenuItem value="kill">Kill</MenuItem>
                <MenuItem value="iterate">Iterate</MenuItem>
              </TextField>
              <TextField
                size="small"
                label="Follow-up (EX-###)"
                value={form.followUp}
                onChange={(e) => set("followUp", e.target.value.toUpperCase())}
                disabled={!data.canEdit}
                error={!!form.followUp && !/^EX-\d{3}$/.test(form.followUp)}
                slotProps={{ htmlInput: { maxLength: 6 } }}
              />
            </div>
            <TextField
              size="small"
              multiline
              minRows={2}
              label="Primary result"
              placeholder="What the exposure counts and SRM check showed; metric lift waits on BigQuery"
              value={form.results}
              onChange={(e) => set("results", e.target.value)}
              disabled={!data.canEdit}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <TextField
              size="small"
              multiline
              minRows={2}
              label="Rationale"
              value={form.rationale}
              onChange={(e) => set("rationale", e.target.value)}
              disabled={!data.canEdit}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <TextField
              size="small"
              multiline
              minRows={2}
              label="Learnings"
              value={form.learnings}
              onChange={(e) => set("learnings", e.target.value)}
              disabled={!data.canEdit}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.guardrailsOk}
                    onChange={(e) => set("guardrailsOk", e.target.checked)}
                    disabled={!data.canEdit}
                  />
                }
                label="Guardrails held"
              />
              <Button
                variant="contained"
                disabled={!data.canEdit || !ready || (!!form.followUp && !/^EX-\d{3}$/.test(form.followUp))}
                onClick={() => setConfirming(true)}
              >
                Log decision
              </Button>
            </div>
          </Paper>

          <Paper className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionTitle>Decisions</SectionTitle>
              <Button variant="outlined" size="small" disabled>
                Export
              </Button>
            </div>
            <TextField
              size="small"
              fullWidth
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search result, rationale or learning"
              className="!my-2"
              slotProps={{ htmlInput: { maxLength: 100 } }}
            />
            {rows === null && <Alert severity="warning">The decision log could not be loaded.</Alert>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm" aria-label="Decisions">
                <thead>
                  <tr className="text-left text-slate-500">
                    {DECISION_COLUMNS.map((c) => (
                      <th key={c} className="py-1 pr-4">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(rows ?? []).map((d) => (
                    <tr key={d.exp_id} className="border-t border-slate-100 align-top">
                      <td className="py-2 pr-4 font-semibold">{d.exp_id}</td>
                      <td className="py-2 pr-4">{d.results_summary}</td>
                      <td className="py-2 pr-4">{d.guardrails_ok ? "Held" : "Breached"}</td>
                      <td className="py-2 pr-4 capitalize">{d.decision}</td>
                      <td className="py-2 pr-4">{d.rationale}</td>
                      <td className="py-2 pr-4">{d.learnings || "—"}</td>
                      <td className="py-2 pr-4">{d.follow_up_exp_id ?? "—"}</td>
                      <td className="py-2 pr-4">
                        {d.decided_by_name ?? "—"}
                        <span className="block text-xs text-slate-500">{fmtRiyadh(d.decided_at)}</span>
                      </td>
                    </tr>
                  ))}
                  {rows?.length === 0 && (
                    <tr className="border-t border-slate-100">
                      <td colSpan={DECISION_COLUMNS.length} className="py-3 text-slate-500">
                        {q.trim() ? "No entry matches." : "No entries yet."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <StubNote>Lift with CI and Export wait on BigQuery.</StubNote>
          </Paper>
          <ReasonDialog
            open={confirming}
            busy={busy}
            title={`Log ${form.decision} for ${form.exp}`}
            confirmLabel="Log decision"
            onClose={() => setConfirming(false)}
            onConfirm={(reason) => void save(reason)}
          >
            <p className="text-sm">One entry per experiment; it cannot be changed after it is logged.</p>
          </ReasonDialog>
        </>
      )}
    </ExpPage>
  );
};

export default ExpDecisions;
