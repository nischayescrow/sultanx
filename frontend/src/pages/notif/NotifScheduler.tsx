import { useState } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import {
  Badge,
  LoadState,
  Note,
  NotifPage,
  PageHeader,
} from "../../features/notif/components/NotifUi";
import { useLoad, useRole } from "../../features/notif/notifHooks";
import { fetchSchedule } from "../../features/notif/services/notif.service";
import { canOpenPath } from "../../lib/navigation/nav.config";
import { toRiyadhInput } from "../../features/game-config/datetime";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const BAR: Record<string, string> = {
  campaign: "border-amber-400 bg-amber-50",
  system: "border-cyan-400 bg-cyan-50",
  cap: "border-red-400 bg-red-50",
  marker: "border-slate-300 bg-slate-50 text-slate-600",
};

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** ADM-24 Send scheduler: campaigns, recurring system sends and season markers by day (dates in UTC). */
const NotifScheduler = () => {
  // DESIGN reads the calendar but not single campaigns.
  const canReview = canOpenPath(useRole(), "/push-notifications/review");
  const [month, setMonth] = useState(() => monthOf(new Date()));
  const cal = useLoad(() => fetchSchedule(month), [month]);

  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => {
    const day = i - lead + 1;
    const inMonth = day >= 1 && day <= days;
    const date = inMonth ? `${month}-${String(day).padStart(2, "0")}` : null;
    return { day, inMonth, items: date ? (cal.data?.items ?? []).filter((it) => it.date === date) : [] };
  });
  const shift = (n: number) => setMonth(monthOf(new Date(y, m - 1 + n, 1)));
  const title = first.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const capWeek = (cal.data?.items ?? []).some((i) => i.kind === "cap");
  const ramadan = cal.data?.ramadan;

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Scheduler"
        title={title}
        sub="Recurring system sends and season markers for Season 1 (test season)."
        actions={
          <>
            <Badge tone="info">System send</Badge>
            <Badge tone="acc">Campaign</Badge>
            <Badge tone="bad">Cap 8 week</Badge>
            <Button variant="outlined" onClick={() => shift(-1)}>‹</Button>
            <Button variant="outlined" onClick={() => shift(1)}>›</Button>
          </>
        }
      />
      <LoadState of={cal} what="the schedule" />
      <div className="overflow-x-auto rounded-md border border-slate-200 p-2">
        <div className="grid gap-2 [grid-template-columns:repeat(7,minmax(130px,1fr))]">
          {DOW.map((d) => <span key={d} className="py-1 text-center text-xs font-bold uppercase tracking-widest text-amber-700">{d}</span>)}
          {cells.map((c, i) => (
            <div key={i} className="flex min-h-[120px] flex-col gap-1 rounded-sm border border-slate-200 p-2">
              <span className={`font-bold ${c.inMonth ? "" : "text-slate-300"}`}>{c.inMonth ? c.day : ""}</span>
              {c.items.map((it, j) =>
                it.ref && canReview ? (
                  <Link key={j} to={`/push-notifications/review?id=${it.ref}`} className={`rounded-sm border px-2 py-1 text-xs font-bold ${BAR[it.kind] ?? BAR.marker}`}>{it.label}</Link>
                ) : (
                  <span key={j} className={`rounded-sm border px-2 py-1 text-xs font-bold ${BAR[it.kind] ?? BAR.marker}`}>{it.label}</span>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      {capWeek && (
        <Note warn>Drop week and season end overlap in the last week, so the weekly cap is 8 for that week only. Campaigns appear here once scheduled.</Note>
      )}
      <Note>
        {ramadan
          ? `Ramadan ${toRiyadhInput(ramadan.from).slice(0, 10)} → ${toRiyadhInput(ramadan.to).slice(0, 10)} (Riyadh): pushes shift into 19:30–23:30 local${ramadan.geos.length ? ` in ${ramadan.geos.join(", ")}` : ""}.`
          : "Ramadan dates are not set (Guardrails → Ramadan dates)."}
      </Note>
    </NotifPage>
  );
};

export default NotifScheduler;
