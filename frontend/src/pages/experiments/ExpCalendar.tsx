import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ReasonDialog from "../../components/ui/ReasonDialog";
import ExpPage, { SectionTitle, StateChip, TierChip } from "../../features/experiments/components/ExpParts";
import { sortExperiments } from "../../features/experiments/experiments.logic";
import { AB_CALENDAR, AB_CALENDAR_SPAN, AB_LAYERS } from "../../features/experiments/experiments.type";
import { fetchAbCollisions, shiftAbPlan, type AbCollision } from "../../features/experiments/governance";
import { apiError } from "../../features/push-notification/push-notification.type";
import {
  fmtRiyadh,
  fromRiyadhInput,
  httpStatus,
  riyadhDay,
  toRiyadhInput,
} from "../../features/game-config/datetime";
import { useExperimentsData } from "../../features/experiments/useExperimentsData";

const DAY = 86_400_000;
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const SPAN_FROM = day(AB_CALENDAR_SPAN.from);
const SPAN_DAYS = (day(AB_CALENDAR_SPAN.to) - SPAN_FROM) / DAY + 1;
const MONTHS = [
  { label: "Jan", from: "2027-01-01" },
  { label: "Feb", from: "2027-02-01" },
  { label: "Mar", from: "2027-03-01" },
];
const at = (iso: string) => ((day(iso) - SPAN_FROM) / DAY / SPAN_DAYS) * 100;
/**
 * SX-58: a label longer than its bar (about one character per day at the 900 px minimum
 * width) goes beside the bar instead of being cut, on whichever side has room.
 */
const labelOutside = (c: { from: string; to: string; text: string }) =>
  c.text.length > (day(c.to) - day(c.from)) / DAY - 1;
/** Bar position for a stored instant, clamped to the shown span. */
const clampAt = (iso: string) => Math.min(100, Math.max(0, at(riyadhDay(iso))));

type Shift = { expId: string; from: string; to: string; hits: AbCollision[] | null } | null;

/**
 * ADM-38 Calendar: the GDD Calendar sheet (A8) with the freeze windows, the
 * planned dates stored per test (§65 M2) and the registry by layer and state.
 * Shifting a plan re-runs the collision check (layer, drop calendar, season
 * boundary, freeze); the game blocks review while a freeze window is hit.
 */
const ExpCalendar = () => {
  const data = useExperimentsData();
  const [shift, setShift] = useState<Shift>(null);
  const [busy, setBusy] = useState(false);
  const planned = (data.gov?.experiments ?? []).filter((e) => e.spec?.planned_start && e.spec?.planned_end);

  const openShift = (expId: string, from: string | null, to: string | null) => {
    setShift({ expId, from: from ? toRiyadhInput(from) : "", to: to ? toRiyadhInput(to) : "", hits: null });
    fetchAbCollisions(expId)
      .then((res) => setShift((s) => (s && s.expId === expId ? { ...s, hits: res.data.data } : s)))
      .catch(() => undefined);
  };
  const validShift =
    !!shift && !!shift.from && !!shift.to && Date.parse(fromRiyadhInput(shift.from)) < Date.parse(fromRiyadhInput(shift.to));

  const saveShift = async (reason: string) => {
    if (!shift || !validShift) return;
    setBusy(true);
    try {
      await shiftAbPlan(shift.expId, fromRiyadhInput(shift.from), fromRiyadhInput(shift.to), reason);
      const hits = (await fetchAbCollisions(shift.expId)).data.data;
      const frozen = hits.some((h) => h.severity === "block");
      toast.success(frozen ? `${shift.expId} moved; it still hits a freeze window` : `${shift.expId} moved`);
      setShift(null);
      await data.reloadGov();
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ExpPage
      data={data}
      title="Experiment calendar"
      subtitle="Soft launch 1 Jan 2027 (EG + MA) · global launch 1 Feb 2027. GDD calendar, all Planned. Freeze windows enforced: GCC launch month (1–28 Feb, no Medium or High starts) and Ramadan (8 Feb – 10 Mar, no economy or pricing tests)."
    >
      {(ab) => (
        <>
          <Paper className="p-4 overflow-x-auto">
            <div className="min-w-[900px]">
              <div className="grid grid-cols-[180px_1fr] gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100 pb-1">
                <span>Layer · test</span>
                <div className="relative h-4">
                  {MONTHS.map((m) => (
                    <span key={m.label} className="absolute" style={{ left: `${at(m.from)}%` }}>
                      {m.label}
                    </span>
                  ))}
                </div>
              </div>
              {AB_CALENDAR.map((c) => {
                const left = at(c.from);
                const right = at(c.to) + 100 / SPAN_DAYS;
                const outside = labelOutside(c);
                return (
                <div key={c.row} className="grid grid-cols-[180px_1fr] gap-2 items-center py-1">
                  <span className="text-sm font-semibold">{c.row}</span>
                  <div className="relative h-8">
                    <div
                      className={`absolute top-0 h-8 rounded border px-2 leading-[1.875rem] text-sm font-semibold truncate ${c.freeze ? "border-red-300 bg-red-50 text-red-800" : "border-slate-300 bg-slate-100"}`}
                      style={{ left: `${left}%`, width: `${right - left}%` }}
                      title={c.text}
                    >
                      {outside ? "" : c.text}
                    </div>
                    {outside && (
                      <span
                        className={`absolute top-0 h-8 px-2 leading-8 text-sm font-semibold whitespace-nowrap ${c.freeze ? "text-red-800" : ""}`}
                        style={right > 60 ? { right: `${100 - left}%` } : { left: `${right}%` }}
                      >
                        {c.text}
                      </span>
                    )}
                    {c.marks?.map((m) => (
                      <span
                        key={m}
                        className="absolute -bottom-1 h-2 w-2 -translate-x-1/2 rounded-full bg-amber-500"
                        style={{ left: `${at(m) + 50 / SPAN_DAYS}%` }}
                        title={`Drop night ${m}`}
                        aria-label={`Drop night ${m}`}
                      />
                    ))}
                  </div>
                </div>
                );
              })}
            </div>
          </Paper>
          <Alert severity="info">
            EX-010 moves to 11–31 Mar, after the Ramadan freeze. EX-005 ends 31 Jan. EX-011 (switchback) owns the 4
            drop nights (7, 14, 21, 28 Jan) and is flagged for interference review. Drop 01 goes live 1 Jan at soft
            launch; weekly drops start Thu 7 Jan (dots = drop nights).
          </Alert>

          <Paper className="p-4 overflow-x-auto">
            <SectionTitle>Planned dates (stored per test, Riyadh time)</SectionTitle>
            <div className="min-w-[900px]">
              {planned.map((e) => {
                const start = e.spec?.planned_start ?? "";
                const end = e.spec?.planned_end ?? "";
                const from = clampAt(start);
                const to = clampAt(end);
                return (
                  <div key={e.exp_id} className="grid grid-cols-[180px_1fr_auto] gap-2 items-center py-1">
                    <span className="text-sm font-semibold">
                      {e.exp_id} · {e.layer}
                    </span>
                    <div className="relative h-8">
                      <div
                        className="absolute top-0 h-8 rounded border border-blue-300 bg-blue-50 px-2 leading-[1.875rem] text-sm truncate"
                        style={{ left: `${from}%`, width: `${Math.max(to - from, 100 / SPAN_DAYS)}%` }}
                        title={`${e.name} · ${fmtRiyadh(start)} → ${fmtRiyadh(end)}`}
                      >
                        {e.name}
                      </div>
                    </div>
                    <Button
                      size="small"
                      disabled={!data.canEdit || e.state === "concluded" || e.state === "rolled_out"}
                      onClick={() => openShift(e.exp_id, start, end)}
                    >
                      Shift
                    </Button>
                  </div>
                );
              })}
              {planned.length === 0 && (
                <p className="text-sm text-slate-500 py-2">No test has planned dates yet. Set them in the Builder spec.</p>
              )}
            </div>
          </Paper>

          <Paper className="p-4 overflow-x-auto">
            <SectionTitle>Registry · by layer</SectionTitle>
            <table className="w-full text-sm" aria-label="Registry by layer">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-4">Layer</th>
                  <th className="py-1 pr-4">Test</th>
                  <th className="py-1 pr-4">Tier</th>
                  <th className="py-1">State</th>
                </tr>
              </thead>
              <tbody>
                {AB_LAYERS.flatMap((layer) =>
                  sortExperiments(ab.experiments.filter((e) => e.layer === layer)).map((e) => (
                    <tr key={e.exp_id} className="border-t border-slate-100">
                      <td className="py-2 pr-4 font-semibold">{layer}</td>
                      <td className="py-2 pr-4">
                        <Link className="hover:underline" to={`/experiments/builder?id=${e.exp_id}`}>
                          {e.exp_id} · {e.name}
                        </Link>
                      </td>
                      <td className="py-2 pr-4">
                        <TierChip tier={e.risk_tier} />
                      </td>
                      <td className="py-2">
                        <StateChip state={e.state} />
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </Paper>
          <ReasonDialog
            open={!!shift}
            busy={busy}
            title={`Shift ${shift?.expId ?? ""}`}
            confirmLabel="Move"
            onClose={() => setShift(null)}
            onConfirm={(reason) => void saveShift(reason)}
          >
            {shift && (
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    type="datetime-local"
                    size="small"
                    label="Start (Riyadh)"
                    value={shift.from}
                    onChange={(ev) => setShift({ ...shift, from: ev.target.value })}
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                  <TextField
                    type="datetime-local"
                    size="small"
                    label="End (Riyadh)"
                    value={shift.to}
                    error={!!shift.from && !!shift.to && !validShift}
                    onChange={(ev) => setShift({ ...shift, to: ev.target.value })}
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                </div>
                {shift.hits && shift.hits.length > 0 && (
                  <Alert severity={shift.hits.some((h) => h.severity === "block") ? "error" : "warning"}>
                    Current plan: {shift.hits.map((h) => h.message).join(" · ")}
                  </Alert>
                )}
                <p className="text-sm text-slate-600">
                  The collision check runs again after the move; a test that hits a freeze window cannot go to review.
                </p>
              </div>
            )}
          </ReasonDialog>
        </>
      )}
    </ExpPage>
  );
};

export default ExpCalendar;
