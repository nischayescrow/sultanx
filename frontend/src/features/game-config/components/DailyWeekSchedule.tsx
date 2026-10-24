import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import { apiError } from "../../push-notification/push-notification.type";
import { httpStatus } from "../datetime";
import type { DailyWeekRow } from "../game-config.type";
import { fetchDailyRewardWeeks } from "../services/game-config.service";

const SOURCE: Record<DailyWeekRow["source"], string> = {
  launch: "Launch week",
  live_ops: "Live Ops",
  none: "No items",
};

const item = (i: DailyWeekRow["day3"]) =>
  i ? (
    <>
      <span className="font-semibold">{i.item_id}</span> {i.name}
    </>
  ) : (
    <span className="text-slate-400">—</span>
  );

/**
 * ADM-44 "This week and next": the game's week list on the server clock. A
 * week with no items (fixed days only) or no Day 5 drop car is flagged (MF4).
 */
const DailyWeekSchedule = () => {
  const [rows, setRows] = useState<DailyWeekRow[] | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    fetchDailyRewardWeeks(12)
      .then((res) => {
        if (live) setRows(res.data.data);
      })
      .catch((error: unknown) => {
        if (httpStatus(error) !== 401) toast.error(apiError(error));
      });
    return () => {
      live = false;
    };
  }, [reload]);

  const missing = rows?.filter((r) => r.warning).length ?? 0;

  return (
    <Paper variant="outlined" className="p-3 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <p className="font-semibold">Upcoming weeks · Day 3, Day 5 rental, Day 7</p>
        {missing > 0 && <Chip size="small" color="warning" label={`${missing} week(s) need items or a drop car`} />}
        <span className="flex-1" />
        <Button size="small" onClick={() => setReload((n) => n + 1)}>Refresh</Button>
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm w-full">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="p-1">Week</th>
              <th className="p-1">Starts</th>
              <th className="p-1">Source</th>
              <th className="p-1">Day 3 · Wednesday</th>
              <th className="p-1">Day 5 · Friday · rental</th>
              <th className="p-1">Day 7 · Sunday · exclusive</th>
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((r) => (
              <tr key={r.iso_week} className={r.current ? "bg-amber-50" : r.warning ? "bg-red-50" : ""}>
                <td className="p-1 font-semibold whitespace-nowrap">
                  {r.iso_week}
                  {r.current ? " · this week" : ""}
                </td>
                <td className="p-1 whitespace-nowrap">{r.week_start}</td>
                <td className="p-1 whitespace-nowrap">
                  {r.warning ? (
                    <Chip size="small" color="warning" label={r.warning} />
                  ) : (
                    `${SOURCE[r.source]}${r.launch_week ? ` ${r.launch_week}` : ""}`
                  )}
                </td>
                <td className="p-1">{item(r.day3)}</td>
                <td className="p-1">
                  {r.day5?.car_id ? (
                    <>
                      <span className="font-semibold">{r.day5.car_id}</span> {r.day5.minutes} min
                    </>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="p-1">{item(r.day7)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Paper>
  );
};

export default DailyWeekSchedule;
