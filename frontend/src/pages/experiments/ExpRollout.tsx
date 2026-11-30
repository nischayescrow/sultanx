import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ReasonDialog from "../../components/ui/ReasonDialog";
import ExpPage, { SectionTitle, StateChip, StubNote, TierChip } from "../../features/experiments/components/ExpParts";
import { inState, pct, rampStages } from "../../features/experiments/experiments.logic";
import {
  ROLLOUT_COPY,
  SHIP_SOAK_H,
  SHIP_STEPS,
  type AbConfig,
  type AbExperiment,
  type AbRiskTier,
} from "../../features/experiments/experiments.type";
import { rolloutAb, type AbRollout, type AbRolloutBody } from "../../features/experiments/governance";
import { fmtRiyadh, httpStatus } from "../../features/game-config/datetime";
import { apiError } from "../../features/push-notification/push-notification.type";
import { useExpChange } from "../../features/experiments/useExpChange";
import { useExperimentsData, type ExperimentsData } from "../../features/experiments/useExperimentsData";

const R = ROLLOUT_COPY;

/** Ship ramp by tier (A13, GDD Admin Panel › Rollout Control). */
const SHIP_RAMP: { tier: AbRiskTier; steps: string }[] = [
  { tier: "high", steps: "1% → 10% → 50% → 100%" },
  { tier: "medium", steps: "10% → 50% → 100%" },
  { tier: "low", steps: "Straight to 100%" },
];

type RolloutAction = AbRolloutBody["action"];

/** Done / Current / Halted / Next of one ship step. */
const stepState = (step: number, r: AbRollout | null) => {
  if (!r) return R.notStarted;
  if (step < r.step_pct || (step === r.step_pct && r.status === "graduated")) return R.stepDone;
  if (step === r.step_pct) return r.status === "halted" ? R.stepHalted : R.stepCurrent;
  return R.stepNext;
};

/**
 * ADM-36 Ship panel (BF34a #15 Rollout Control): a concluded test with a
 * "ship" decision ramps its winner by tier with a 24-hour soak per step; at
 * 100 % the value graduates into live-ops config as a config draft. The game
 * checks the ramp role, the tier ramp and the soak.
 */
const ShipPanel = ({ data, ab }: { data: ExperimentsData; ab: AbConfig }) => {
  const [params] = useSearchParams();
  const ships = inState(ab, "concluded", "rolled_out").filter(
    (e) => data.govOf(e.exp_id)?.decision?.decision === "ship",
  );
  const [picked, setPicked] = useState(params.get("id") ?? "");
  const exp: AbExperiment | undefined = ships.find((e) => e.exp_id === picked) ?? ships[0];
  const gov = exp ? data.govOf(exp.exp_id) : null;
  const rollout = gov?.spec?.rollout ?? null;
  const candidates = exp?.variants.filter((v) => !v.control) ?? [];
  const [winner, setWinner] = useState("");
  const [confirming, setConfirming] = useState<RolloutAction | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  if (!exp) {
    return (
      <Paper className="p-4">
        <SectionTitle>{R.ramp}</SectionTitle>
        <p className="text-sm text-slate-500">{R.noShip}</p>
      </Paper>
    );
  }

  const tier = exp.risk_tier;
  // A winner picked on another experiment is ignored: only this experiment's non-control variants count.
  const picks = candidates.some((v) => v.id === winner) ? winner : "";
  const winnerId = rollout?.winner_variant_id ?? (picks || candidates[0]?.id || "");
  const nameOf = (id: string) => gov?.variants.find((v) => v.id === id)?.name;
  const soakH = tier ? SHIP_SOAK_H[tier] : 0;
  const soakEnds =
    rollout?.status === "ramping" && rollout.step_at && soakH > 0
      ? new Date(new Date(rollout.step_at).getTime() + soakH * 3_600_000).toISOString()
      : null;
  const actionLabel = (a: RolloutAction) => (a === "promote" ? R.promote : a === "halt" ? R.halt : R.resume);

  const send = async (action: RolloutAction, reason: string) => {
    setBusy(true);
    try {
      await rolloutAb(exp.exp_id, {
        action,
        ...(action === "promote" && !rollout ? { winner_variant_id: winnerId } : {}),
        comment: comment.trim(),
        ...(reason ? { reason } : {}),
      });
      toast.success(R.done(actionLabel(action), exp.exp_id));
      setConfirming(null);
      setComment("");
      await data.reloadGov();
    } catch (error) {
      // Soak not over, halted, already at 100 %, or a changed rollout: the game says which.
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper className="p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SectionTitle>{R.shipTitle(exp.exp_id, exp.name)}</SectionTitle>
        <TierChip tier={tier} />
        <StateChip state={exp.state} />
        {rollout && <span className="text-sm text-slate-600">{R.status[rollout.status]}</span>}
        <span className="grow" />
        {rollout?.status === "halted" ? (
          <Button variant="outlined" disabled={!data.canRamp || busy} onClick={() => setConfirming("resume")}>
            {R.resume}
          </Button>
        ) : (
          <Button variant="outlined" color="error" disabled={!data.canRamp || busy || rollout?.status !== "ramping"}
            onClick={() => setConfirming("halt")}>
            {R.halt}
          </Button>
        )}
        <Button variant="contained"
          disabled={!data.canRamp || busy || !tier || !winnerId || rollout?.status === "halted" || rollout?.status === "graduated"}
          onClick={() => setConfirming("promote")}>
          {R.promote}
        </Button>
      </div>
      <div className="flex flex-wrap gap-3">
        {ships.length > 1 && (
          <TextField select size="small" label={R.pick} value={exp.exp_id} sx={{ minWidth: 260 }}
            onChange={(e) => {
              setPicked(e.target.value);
              setWinner("");
              setComment("");
            }}>
            {ships.map((e) => (
              <MenuItem key={e.exp_id} value={e.exp_id}>{e.exp_id} · {e.name}</MenuItem>
            ))}
          </TextField>
        )}
        <TextField select size="small" label={R.winner} value={winnerId} sx={{ minWidth: 220 }}
          disabled={!!rollout || !data.canRamp} onChange={(e) => setWinner(e.target.value)}>
          {candidates.map((v) => (
            <MenuItem key={v.id} value={v.id}>{v.id}{nameOf(v.id) ? ` · ${nameOf(v.id)}` : ""}</MenuItem>
          ))}
        </TextField>
      </div>
      {tier && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SHIP_STEPS[tier].map((step) => (
            <div key={step} className="rounded-md border border-slate-200 p-3 flex flex-col gap-1">
              <b className="text-lg">{step}%</b>
              <span className="text-sm text-slate-600">{stepState(step, rollout)}</span>
            </div>
          ))}
        </div>
      )}
      {soakEnds && <p className="text-sm">{R.soakUntil(fmtRiyadh(soakEnds))}</p>}
      {rollout?.status === "graduated" && (
        <Alert severity="success">
          {rollout.graduation
            ? R.graduated(rollout.graduation.key, rollout.graduation.version, rollout.graduation.param, rollout.graduation.value)
            : R.graduatedManual}
        </Alert>
      )}
      {!data.canRamp && <p className="text-xs text-slate-500">{R.rampRole}</p>}
      {rollout && rollout.history.length > 0 && (
        <>
          <SectionTitle>{R.history}</SectionTitle>
          <ul className="text-sm">
            {rollout.history.map((h, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 py-1.5">
                <span>
                  {actionLabel(h.action)} · {h.pct}% · <b>{h.by_name ?? h.role}</b> · {h.role}
                  {h.comment ? ` · “${h.comment}”` : ""}
                </span>
                <span className="text-slate-500">{fmtRiyadh(h.at)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <ReasonDialog open={!!confirming} busy={busy} maxReason={500}
        title={confirming ? `${actionLabel(confirming)} ${exp.exp_id}` : ""}
        confirmLabel={confirming ? actionLabel(confirming) : R.promote}
        onClose={() => setConfirming(null)}
        onConfirm={(reason) => confirming && void send(confirming, reason)}>
        {confirming && <p className="text-sm">{R.confirm[confirming]}</p>}
        <TextField label={R.comment} size="small" multiline minRows={2} value={comment}
          onChange={(e) => setComment(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />
      </ReasonDialog>
    </Paper>
  );
};

const Body = ({ data, ab }: { data: ExperimentsData; ab: AbConfig }) => {
  const change = useExpChange(data, ab);
  const list = inState(ab, "running", "paused", "concluded");
  const [params] = useSearchParams();
  const [picked, setPicked] = useState(params.get("id") ?? "");
  const exp = list.find((e) => e.exp_id === picked) ?? list[0];

  return (
    <>
      <Paper className="p-4">
        <SectionTitle>Ship ramp by risk tier</SectionTitle>
        <table className="w-full text-sm" aria-label="Ramp steps per tier">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Tier</th>
              <th className="py-1 pr-4">Steps</th>
              <th className="py-1">Soak</th>
            </tr>
          </thead>
          <tbody>
            {SHIP_RAMP.map((r) => (
              <tr key={r.tier} className="border-t border-slate-100">
                <td className="py-2 pr-4">
                  <TierChip tier={r.tier} />
                </td>
                <td className="py-2 pr-4">{r.steps}</td>
                <td className="py-2">24 hours with guardrail watch at each step</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Paper>

      <ShipPanel data={data} ab={ab} />

      <Paper className="p-4 flex flex-col gap-3">
        <SectionTitle>Test ramp and halt</SectionTitle>
        {!exp ? (
          <p className="text-sm text-slate-500">No running, paused or concluded experiment.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <TextField
                select
                size="small"
                label="Experiment"
                value={exp.exp_id}
                onChange={(event) => setPicked(event.target.value)}
                sx={{ minWidth: 280 }}
              >
                {list.map((e) => (
                  <MenuItem key={e.exp_id} value={e.exp_id}>
                    {e.exp_id} · {e.name}
                  </MenuItem>
                ))}
              </TextField>
              <span className="text-sm text-slate-600">{exp.layer}</span>
              <TierChip tier={exp.risk_tier} />
              <StateChip state={exp.state} />
              <Button
                variant="outlined"
                color="warning"
                disabled={!data.canRamp || exp.state !== "running"}
                onClick={() =>
                  change.request(
                    exp,
                    { state: "paused" },
                    `Halt ${exp.exp_id}`,
                    "Halt pauses the test: a paused test serves control to everyone once this draft is live.",
                  )
                }
              >
                Halt
              </Button>
            </div>
            <p className="text-sm">
              Test traffic now {pct(exp.traffic_bp)}. In-test traffic ramp:{" "}
              {rampStages(exp)
                .map((bp) => pct(bp))
                .join(" → ")}
              {exp.risk_tier === "high" ? " (High tier, absolute)" : " (share of the layer max)"}.
            </p>
            <div className="flex flex-col gap-1">
              <StubNote>
                Guardrail watch (other-challenge completion, session length) and the convergence gate are not available:
                waits on Maulik M3 (analytics) and M2.
              </StubNote>
              {exp.exp_id === "EX-017" && (
                <Alert severity="info">
                  EX-017 tests every 3rd slot (B) vs every 4th (A, default); Lobby Config range 3–5.
                </Alert>
              )}
            </div>
          </>
        )}
      </Paper>
      {change.dialog}
    </>
  );
};

/** ADM-36 Rollout control: ship ramp (Promote / Halt / Resume, BF34a #15) and the test Halt (pause via draft). */
const ExpRollout = () => {
  const data = useExperimentsData();
  return (
    <ExpPage
      data={data}
      title="Rollout"
      subtitle="Ramp by tier: High 1 → 10 → 50 → 100% · Medium 10 → 50 → 100% · Low straight to 100%. 24-hour soak and guardrail watch at each step."
    >
      {(ab) => <Body data={data} ab={ab} />}
    </ExpPage>
  );
};

export default ExpRollout;
