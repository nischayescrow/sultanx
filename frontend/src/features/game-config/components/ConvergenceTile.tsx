import { useEffect, useState } from "react";
import Paper from "@mui/material/Paper";
import { type ConvergenceRead, fetchConvergence, lastWeek } from "../warehouse";

/**
 * ADM-05 Car Grab "Convergence" tile (BF34b #3; Ashish 2026-12-01 row 15:
 * players who reach the spawn ping ÷ players in the room when the
 * announcement goes out, per announcement; gate 50 %, red flag 35 %, both
 * in `club_car_grab`). Row 19: the week is the average of each
 * announcement's % (each counts the same), plus the number of announcements
 * under the red flag. Warehouse read, display only; "Not connected yet"
 * until the BigQuery reader (A26) exists.
 */
const ConvergenceTile = () => {
  const [read, setRead] = useState<ConvergenceRead | null | undefined>(undefined);

  useEffect(() => {
    fetchConvergence()
      .then((res) => setRead(res.data.data))
      .catch(() => setRead(null));
  }, []);

  const week = lastWeek(read?.weeks);
  const pct = week?.convergence_pct;
  const tone = week?.red_flag ? "text-red-600" : week?.below_gate ? "text-amber-600" : "";

  return (
    <Paper variant="outlined" className="p-3 max-w-md">
      <p className="text-sm text-slate-500">Convergence</p>
      <p className={`text-3xl font-bold ${tone}`}>
        {read === undefined ? "…" : pct != null ? `${pct}%` : "—"}
      </p>
      <p className="text-xs text-slate-500">
        Players who reach the spawn ping ÷ players in the room when the announcement goes out, per
        announcement; the week is the average of each announcement&apos;s % (each counts the same). Gate{" "}
        {read?.gate_pct ?? 50}% · red flag under {read?.red_flag_pct ?? 35}%.
      </p>
      {read === null && <p className="text-xs text-slate-500">Your role cannot read this KPI.</p>}
      {read && !read.weeks && <p className="text-xs text-slate-500">Not connected yet (warehouse).</p>}
      {week && (
        <p className={`text-sm ${(week.announcements_below_red_flag ?? 0) > 0 ? "text-red-600" : "text-slate-600"}`}>
          {week.announcements_below_red_flag ?? 0} of {week.grabs} announcements under {read?.red_flag_pct ?? 35}%
        </p>
      )}
      {week && (
        <p className="text-xs text-slate-500">
          Week {week.week} · {week.reached.toLocaleString("en-US")} of{" "}
          {week.players.toLocaleString("en-US")} players · {week.grabs} Grabs
          {week.red_flag ? ` · red flag (under ${read?.red_flag_pct}%)` : week.below_gate ? " · below the gate" : ""}
        </p>
      )}
    </Paper>
  );
};

export default ConvergenceTile;
