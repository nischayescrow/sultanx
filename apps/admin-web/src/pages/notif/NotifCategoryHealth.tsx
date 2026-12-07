import {
  AnalyticsTabs,
  LoadState,
  NotifPage,
  PageHeader,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { useLoad } from "../../features/notif/notifHooks";
import { fetchCategoryHealth } from "../../features/notif/services/notif.service";
import { CATEGORY_LABEL, pct } from "../../features/notif/notif.type";

/** Tiny 4-bar trend of pushes held by opt-out per week, oldest to newest. */
const Trend = ({ weeks, from }: { weeks: number[]; from?: string }) => {
  const peak = Math.max(1, ...weeks);
  const since = from ? new Date(from).toISOString().slice(0, 10) : "the first week";
  return (
    <div className="flex h-6 w-24 items-end gap-1" title={`Pushes held by opt-out per week since ${since}: ${weeks.join(" · ")}`}>
      {weeks.map((n, i) => (
        <div key={i} className="flex-1 bg-amber-500" style={{ height: `${Math.max(n > 0 ? 8 : 2, (n / peak) * 100)}%` }} />
      ))}
    </div>
  );
};

/** ADM-28b Category health: opt-in base, opt-out trend, fatigue and quiet-hour violations by category. */
const NotifCategoryHealth = () => {
  const h = useLoad(fetchCategoryHealth);
  const d = h.data;
  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Analytics"
        title="Category health"
        sub="Opt-in base, opt-out trend, fatigue and quiet-hour violations by category."
      />
      <LoadState of={h} what="category health" />
      <AnalyticsTabs on="health" />
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))]">
        {[
          ["Opted in", d ? pct(d.opted_in) : null, d ? `${d.players.toLocaleString()} Captains with a notification profile` : ""],
          ["Fatigued (SG-16)", d ? pct(d.fatigued) : null, "Throttled to P0 transactional only"],
          ["Quiet-hour violations", d ? d.quiet_hour_violations_30d.toLocaleString() : null, "Last 30 days; should be 0"],
        ].map(([label, value, note]) => (
          <div key={label as string} className="flex flex-col gap-1 rounded-md border border-slate-200 p-4">
            <span className="text-xs font-bold uppercase tracking-widest text-amber-700">{label}</span>
            <b className="text-3xl">{value ?? <Tbd>[N]</Tbd>}</b>
            <span className="text-sm text-slate-500">{note}</span>
          </div>
        ))}
      </div>
      <Table head={["Category", "Opt-in", "Opt-out", "Trend"]}>
        {(d?.categories ?? []).map((c) => (
          <tr key={c.category}>
            <td className="font-bold">{CATEGORY_LABEL[c.category]}</td>
            <td className="text-right">{pct(c.opt_in)}</td>
            <td className="text-right">{pct(c.opt_out)}</td>
            <td>
              <div className="flex items-center gap-3">
                {c.suppressed_optout_weekly?.length ? <Trend weeks={c.suppressed_optout_weekly} from={d?.trend_weeks_from} /> : <Tbd>—</Tbd>}
                <span className="text-sm text-slate-500">{c.suppressed_optout_30d.toLocaleString()} held in 30 days</span>
              </div>
            </td>
          </tr>
        ))}
      </Table>
    </NotifPage>
  );
};

export default NotifCategoryHealth;
