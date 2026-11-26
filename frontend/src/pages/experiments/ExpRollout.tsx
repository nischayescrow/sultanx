import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ExpPage, { SectionTitle, StateChip, StubNote, TierChip } from "../../features/experiments/components/ExpParts";
import { inState, pct, rampStages } from "../../features/experiments/experiments.logic";
import type { AbConfig, AbRiskTier } from "../../features/experiments/experiments.type";
import { useExpChange } from "../../features/experiments/useExpChange";
import { useExperimentsData, type ExperimentsData } from "../../features/experiments/useExperimentsData";

/** Ship ramp by tier (A13, GDD Admin Panel › Rollout Control). */
const SHIP_RAMP: { tier: AbRiskTier; steps: string }[] = [
  { tier: "high", steps: "1% → 10% → 50% → 100%" },
  { tier: "medium", steps: "10% → 50% → 100%" },
  { tier: "low", steps: "Straight to 100%" },
];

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
        <div className="mt-3">
          <StubNote>
            Step state (done, current, next) and the Promote / Graduate action are not stored yet: waits on Maulik M2
            (where rollout state lives).
          </StubNote>
        </div>
      </Paper>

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
              <Button variant="contained" disabled>
                Promote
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
              <StubNote>
                At 100% the value graduates into live-ops config and the experiment flag is removed: Promote waits on
                Maulik M2.
              </StubNote>
            </div>
          </>
        )}
      </Paper>
      {change.dialog}
    </>
  );
};

/** ADM-36 Rollout control: ramp steps per tier (read-only) and Halt (pause via draft). */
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
