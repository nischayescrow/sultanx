import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import ExpPage, { SectionTitle, StateChip, StubNote } from "../../features/experiments/components/ExpParts";
import { inState, nextRamp, pct } from "../../features/experiments/experiments.logic";
import type { AbConfig, AbExposureRow, AbExposures } from "../../features/experiments/experiments.type";
import { useExpChange } from "../../features/experiments/useExpChange";
import { useExperimentsData, type ExperimentsData } from "../../features/experiments/useExperimentsData";

/** BF16 (Maulik §83 #3): tests whose arm lasts a term (Riyadh). */
const TERM: Record<string, string> = { "EX-006": "Daily Reward week", "EX-007": "mission day" };

const riyadh = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    timeZone: "Asia/Riyadh",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }) + " Riyadh";

/** Exposures of the most recent UTC day in the feed (today, still counting). */
const lastDay = (row: AbExposureRow | undefined) =>
  row ? row.variants.reduce((sum, v) => sum + (v.daily[v.daily.length - 1] ?? 0), 0) : null;

const Rows = ({ data, ab, exposures }: { data: ExperimentsData; ab: AbConfig; exposures: AbExposures | null }) => {
  const change = useExpChange(data, ab);
  const live = inState(ab, "running", "paused");
  const day = exposures?.days[exposures.days.length - 1];
  return (
    <>
      <Paper className="p-4 overflow-x-auto">
        <SectionTitle>Running experiments</SectionTitle>
        <table className="w-full text-sm" aria-label="Running experiments">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Experiment</th>
              <th className="py-1 pr-4">Layer</th>
              <th className="py-1 pr-4">Ramp</th>
              <th className="py-1 pr-4">Exposed / day{day ? ` (${day})` : ""}</th>
              <th className="py-1 pr-4">SRM p</th>
              <th className="py-1 pr-4">Guardrails</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {live.map((e) => {
              const row = exposures?.experiments.find((x) => x.exp_id === e.exp_id);
              const up = nextRamp(e);
              const effectAt = data.govOf(e.exp_id)?.takes_effect_at ?? null;
              return (
                <tr key={e.exp_id} className="border-t border-slate-100 align-middle">
                  <td className="py-2 pr-4 font-semibold">
                    <Link className="hover:underline" to={`/experiments/builder?id=${e.exp_id}`}>
                      {e.exp_id} · {e.name}
                    </Link>
                    <span className="ml-2">
                      <StateChip state={e.state} />
                    </span>
                    {effectAt && (
                      <div className="text-xs font-normal text-amber-700">
                        Takes effect at {riyadh(effectAt)}: new assignments stopped; Captains already in an arm finish
                        this {TERM[e.exp_id] ?? "term"}.
                      </div>
                    )}
                  </td>
                  <td className="py-2 pr-4">{e.layer}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{pct(e.traffic_bp)}</td>
                  <td className="py-2 pr-4">{lastDay(row)?.toLocaleString("en-US") ?? "—"}</td>
                  <td className="py-2 pr-4">
                    {row?.srm ? (
                      <Chip
                        size="small"
                        color={row.srm.fail ? "error" : "success"}
                        label={row.srm.p < 0.001 ? "< 0.001" : row.srm.p.toFixed(3)}
                      />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-2 pr-4">
                    {row?.country_check ? (
                      <Chip
                        size="small"
                        color={row.country_check.alert ? "error" : "default"}
                        title="Store country ≠ Play region at purchase; these Captains are left out of the EX-013 analysis. Alert above 2 % of EX-013 buyers."
                        label={`Country mismatch ${row.country_check.mismatched.toLocaleString("en-US")} / ${row.country_check.buyers.toLocaleString("en-US")} buyers (${row.country_check.pct}%)${row.country_check.alert ? " · above 2 %" : ""}`}
                      />
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    {e.state === "running" ? (
                      <Button
                        size="small"
                        disabled={!data.canRamp}
                        onClick={() =>
                          change.request(
                            e,
                            { state: "paused" },
                            `Pause ${e.exp_id}`,
                            TERM[e.exp_id]
                              ? `New assignments stop once this draft is live. Captains already in an arm finish the current ${TERM[e.exp_id]} on it, then get control (no mid-term change).`
                              : "Kill switch: a paused test serves control to everyone once this draft is live.",
                          )
                        }
                      >
                        Pause
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        disabled={!data.canRamp}
                        onClick={() =>
                          change.request(
                            e,
                            { state: "running" },
                            `Resume ${e.exp_id}`,
                            "The test serves its variants again once this draft is live.",
                          )
                        }
                      >
                        Resume
                      </Button>
                    )}
                    <Button
                      size="small"
                      disabled={!data.canRamp || up === null}
                      onClick={() =>
                        up !== null &&
                        change.request(
                          e,
                          { traffic_bp: up },
                          `Ramp up ${e.exp_id} to ${pct(up)}`,
                          `Traffic goes from ${pct(e.traffic_bp)} to ${pct(up)} (${e.risk_tier === "high" ? "High tier ramp 5 → 20 → 40%" : "ramp 1 → 10 → 50 → 100% of the layer max"}).`,
                        )
                      }
                    >
                      Ramp up
                    </Button>
                  </td>
                </tr>
              );
            })}
            {live.length === 0 && (
              <tr>
                <td colSpan={7} className="py-3 text-slate-500">
                  No running or paused experiments.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {data.exposuresFailed && <p className="mt-2 text-sm text-amber-700">Exposure counts could not be loaded.</p>}
        {/* A concluded / rolled-out EX-006 or EX-007 still serves current-term Captains until `takes_effect_at`
            (the game sends it only while that term runs). */}
        {inState(ab, "concluded", "rolled_out")
          .map((e) => ({ e, at: data.govOf(e.exp_id)?.takes_effect_at ?? null }))
          .filter(({ at }) => !!at)
          .map(({ e, at }) => (
            <p key={e.exp_id} className="mt-2 text-sm text-amber-700">
              <Link className="font-semibold hover:underline" to={`/experiments/builder?id=${e.exp_id}`}>
                {e.exp_id} · {e.name}
              </Link>{" "}
              is {e.state === "concluded" ? "concluded" : "rolled out"}; it takes effect at {riyadh(at!)}: Captains
              already in an arm finish this {TERM[e.exp_id] ?? "term"}.
            </p>
          ))}
        <div className="mt-3 flex flex-col gap-1">
          <StubNote>
            Exposed / day is the current UTC day so far. A red SRM badge means the sample ratio check failed (p &lt;
            0.001) and the test is invalid.
          </StubNote>
          <StubNote>
            Guardrail sparklines (crash-free sessions, quit / disconnect, RC faucet, notification opt-out) are not
            available: GA4 / BigQuery is not in the game backend (waits on analytics, M3).
          </StubNote>
        </div>
      </Paper>
      {change.dialog}
    </>
  );
};

/**
 * ADM-33 Live monitor: running and paused tests with ramp, exposures per day
 * and the SRM badge. Pause (the kill switch: paused serves control) and Ramp
 * up are drafts of the `ab` key.
 */
const ExpMonitor = () => {
  const data = useExperimentsData(true);
  return (
    <ExpPage
      data={data}
      title="Live monitor"
      subtitle="Exposures per day by variant, SRM p-value badge, guardrail sparklines and ramp stage. A red SRM badge means auto-pause has fired. Pause is the kill switch: a paused test serves control."
    >
      {(ab) => <Rows data={data} ab={ab} exposures={data.exposures} />}
    </ExpPage>
  );
};

export default ExpMonitor;
