import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { formatPushDate } from "../../features/push-notification/push-notification.type";
import {
  AnalyticsTabs,
  Kv,
  LoadState,
  NotifPage,
  PageHeader,
  Panel,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad } from "../../features/notif/notifHooks";
import { fetchCampaigns, fetchScorecard } from "../../features/notif/services/notif.service";
import { pct, ratio, type Scorecard } from "../../features/notif/notif.type";

/** ADM-28a Campaign scorecards: judged on uplift against the permanent 5% holdout, not opens. */
const NotifScorecards = () => {
  const list = useLoad(() => fetchCampaigns({ status: "running,completed,paused,scheduled", limit: 100 }));
  const [id, setId] = useState("");
  const [loaded, setCard] = useState<Scorecard | null>(null);

  useEffect(() => {
    if (id) void attempt(async () => setCard((await fetchScorecard(id)).data.data));
  }, [id]);
  const card = loaded?.campaign.id === id ? loaded : null;

  const total = (k: "sent" | "delivered" | "opened" | "deep_link") => (card?.variants ?? []).reduce((n, v) => n + v[k], 0);
  const sent = total("sent");
  const optOutRate = card && sent + card.opt_out > 0 ? card.opt_out / (sent + card.opt_out) : null;
  const optOutOver = optOutRate != null && optOutRate >= 0.005;
  const funnel: [string, number | null][] = [
    ["Sent", sent],
    ["Delivered", total("delivered")],
    ["Opened", total("opened")],
    ["Deep link", total("deep_link")],
    ["Converted", null],
  ];

  const exportCsv = () => {
    if (!card) return;
    const rows = [["variant", "sent", "delivered", "opened", "deep_link", "dismissed"], ...card.variants.map((v) => [v.variant, v.sent, v.delivered, v.opened, v.deep_link, v.dismissed])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${card.campaign.nt}-${card.campaign.id}-scorecard.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Analytics"
        title="Campaign scorecards"
        sub="Judged on uplift against the permanent 5% holdout, not opens."
        actions={
          <>
            <TextField select size="small" label="Campaign" sx={{ minWidth: 320 }} value={id} onChange={(e) => setId(e.target.value)}>
              {(list.data ?? []).map((c) => <MenuItem key={c.id} value={c.id}>{c.nt} · {c.name}</MenuItem>)}
            </TextField>
            <Button variant="outlined" disabled={!card} onClick={exportCsv}>Export</Button>
          </>
        }
      />
      <LoadState of={list} what="campaigns" />
      <AnalyticsTabs on="score" />
      {card && (
        <>
          <Panel
            label={`${card.campaign.nt} · ${card.campaign.name} · ${formatPushDate(card.campaign.next_run_at ?? card.campaign.updated_at)}`}
            right={card.uplift == null ? <Tbd>Uplift [VALUE] · needs analytics</Tbd> : <b>Uplift {(card.uplift * 100).toFixed(1)}%</b>}
          >
            {funnel.map(([k, n]) => <Kv key={k} k={k} v={n == null ? <Tbd>[N] · [%]</Tbd> : `${n.toLocaleString()} · ${ratio(n, sent)}`} />)}
            <Kv k="Holdout (not sent)" v={card.holdout.toLocaleString()} />
            <Kv
              k="Opt-out (campaign total)"
              v={<span className={optOutOver ? "rounded-sm bg-amber-100 px-2 py-0.5 text-amber-800" : ""}>{card.opt_out.toLocaleString()} · {pct(optOutRate)}{optOutOver ? " · at or over 0.5%" : ""}</span>}
            />
          </Panel>
          <Table head={["Variant", "Sent", "Open", "Deep link", "Conversion", "Opt-out"]}>
            {card.variants.map((v) => (
              <tr key={v.variant}>
                <td className="font-bold">{v.variant}</td>
                <td className="text-right">{v.sent.toLocaleString()}</td>
                <td className="text-right">{ratio(v.opened, v.sent)}</td>
                <td className="text-right">{ratio(v.deep_link, v.sent)}</td>
                <td className="text-right">{v.converted == null ? <Tbd>[%]</Tbd> : ratio(v.converted, v.sent)}</td>
                <td className="text-right">{v.opt_out == null ? "—" : `${v.opt_out.toLocaleString()} · ${ratio(v.opt_out, v.sent + v.opt_out)}`}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
      <p className="text-sm text-slate-500">Opt-out per campaign must stay under 0.5%. Conversion and uplift arrive with the analytics pipeline.</p>
    </NotifPage>
  );
};

export default NotifScorecards;
