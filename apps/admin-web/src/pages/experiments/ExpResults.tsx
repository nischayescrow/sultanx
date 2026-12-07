import { useState } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import ExpPage, { SectionTitle, StateChip, StubNote } from "../../features/experiments/components/ExpParts";
import { pct, sortExperiments } from "../../features/experiments/experiments.logic";
import type { AbConfig } from "../../features/experiments/experiments.type";
import { useExperimentsData, type ExperimentsData } from "../../features/experiments/useExperimentsData";

const n = (value: number) => value.toLocaleString("en-US");

const Body = ({ data, ab }: { data: ExperimentsData; ab: AbConfig }) => {
  const list = sortExperiments(ab.experiments.filter((e) => e.state !== "draft" && e.state !== "review"));
  const [picked, setPicked] = useState<string>("");
  const exp = list.find((e) => e.exp_id === picked) ?? list[0];
  const row = exp ? data.exposures?.experiments.find((x) => x.exp_id === exp.exp_id) : undefined;
  const days = data.exposures?.days ?? [];

  if (!exp) {
    return (
      <Paper className="p-4">
        <p className="text-sm text-slate-500">No experiment has started yet, so there are no results.</p>
      </Paper>
    );
  }

  return (
    <>
      <Paper className="p-4 flex flex-wrap items-center gap-3">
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
        <StateChip state={exp.state} />
      </Paper>

      <Paper className="p-4 overflow-x-auto">
        <SectionTitle>Exposures per variant</SectionTitle>
        {!row ? (
          <p className="text-sm text-slate-500">
            {data.exposuresFailed ? "Exposure counts could not be loaded." : "No exposures recorded for this test yet."}
          </p>
        ) : (
          <>
            <table className="w-full text-sm" aria-label="Exposures per variant">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-4">Variant</th>
                  <th className="py-1 pr-4">Planned split</th>
                  <th className="py-1 pr-4">Exposed</th>
                  <th className="py-1 pr-4">Observed split</th>
                  {days.map((d) => (
                    <th key={d} className="py-1 pr-3 whitespace-nowrap font-normal">
                      {d.slice(5)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {row.variants.map((v) => (
                  <tr key={v.id} className="border-t border-slate-100">
                    <td className="py-2 pr-4 font-semibold">
                      {v.id}
                      {v.control ? " (control)" : ""}
                    </td>
                    <td className="py-2 pr-4">{pct(v.weight_bp)}</td>
                    <td className="py-2 pr-4">{n(v.exposed)}</td>
                    <td className="py-2 pr-4">
                      {row.total > 0 ? `${Math.round((v.exposed / row.total) * 1000) / 10}%` : "—"}
                    </td>
                    {days.map((d, i) => (
                      <td key={d} className="py-2 pr-3">
                        {n(v.daily[i] ?? 0)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t border-slate-100 text-slate-500">
                  <td className="py-2 pr-4">Global holdout</td>
                  <td className="py-2 pr-4">—</td>
                  <td className="py-2 pr-4">{n(row.holdout)}</td>
                  <td className="py-2 pr-4">—</td>
                  <td colSpan={days.length} />
                </tr>
              </tbody>
            </table>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">Sample ratio check (SRM)</span>
              {row.srm ? (
                <>
                  <Chip
                    size="small"
                    color={row.srm.fail ? "error" : "success"}
                    label={row.srm.fail ? "Failed: test invalid" : "Passed"}
                  />
                  <span className="text-slate-600">
                    chi-sq {row.srm.chi_sq.toFixed(2)} · df {row.srm.df} · p{" "}
                    {row.srm.p < 0.001 ? "< 0.001" : row.srm.p.toFixed(3)}
                  </span>
                </>
              ) : (
                <span className="text-slate-500">Not enough exposures or variants yet.</span>
              )}
              <span className="text-slate-500">· Exposures in the arms {n(row.total)} (holdout not counted)</span>
            </div>
          </>
        )}
      </Paper>

      <Paper className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle>Primary metric, guardrails and secondaries</SectionTitle>
          <div className="flex flex-wrap items-center gap-2">
            {/* A13: CUPED and Winsorized switches; on by default per the Stats Method sheet. */}
            <FormControlLabel control={<Switch checked disabled size="small" />} label="CUPED" />
            <FormControlLabel control={<Switch checked disabled size="small" />} label="Winsorized" />
            <Button variant="outlined" disabled>
              Export
            </Button>
            <Button variant="contained" component={Link} to={`/experiments/decisions?id=${exp.exp_id}`}>
              Propose decision
            </Button>
          </div>
        </div>
        <StubNote>
          Needs BigQuery: metric results, lift with CI, CUPED and the sequential boundary chart wait for BigQuery
          access. Only exposure counts and the SRM check from the game's own exposure records are shown; no numbers
          are estimated. Export waits on BigQuery too.
        </StubNote>
      </Paper>
    </>
  );
};

/**
 * ADM-35 Results: exposure counts per variant and the SRM check, from the
 * game's exposure log. Metric results need BigQuery (Maulik §65 M3).
 */
const ExpResults = () => {
  const data = useExperimentsData(true);
  return (
    <ExpPage
      data={data}
      title="Results"
      subtitle="Exposures per variant and the sample ratio check. An SRM failure invalidates the test."
    >
      {(ab) => <Body data={data} ab={ab} />}
    </ExpPage>
  );
};

export default ExpResults;
