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
            <td>{c.suppressed_optout_30d.toLocaleString()} pushes held by opt-out in 30 days</td>
          </tr>
        ))}
      </Table>
    </NotifPage>
  );
};

export default NotifCategoryHealth;
