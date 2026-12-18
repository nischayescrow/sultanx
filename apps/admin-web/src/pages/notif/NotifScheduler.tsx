import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import {
  Badge,
  ConfirmDialog,
  LoadState,
  Note,
  NotifPage,
  PageHeader,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole } from "../../features/notif/notifHooks";
import { RESCHEDULABLE, type Campaign, type CampaignSchedule } from "../../features/notif/notif.type";
import {
  fetchCampaign,
  fetchCampaignClash,
  type CampaignClash,
  fetchGuardrails,
  fetchSchedule,
  rescheduleCampaign,
} from "../../features/notif/services/notif.service";
import { canPush } from "../../features/push-notification/push-access";
import { canOpenPath } from "../../lib/navigation/nav.config";
import { toRiyadhInput } from "../../features/game-config/datetime";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const BAR: Record<string, string> = {
  campaign: "border-amber-400 bg-amber-50",
  system: "border-cyan-400 bg-cyan-50",
  cap: "border-red-400 bg-red-50",
  marker: "border-slate-300 bg-slate-50 text-slate-600",
};

const COPY = {
  ramadan: "Ramadan",
  drag: "Drag a campaign to another day to reschedule it.",
  recurring: "Recurring campaigns reschedule from the campaign list.",
  notAllowed: "This campaign can no longer be rescheduled.",
  reapproval: "The window changes, so the campaign goes back to review and needs a fresh approval.",
  draftNote: "This draft stays a draft.",
  ramadanDay: "This day is inside the Ramadan dates: sends in fasting geos shift into the post-iftar window.",
  estimate: "Estimate (campaign count, not players in both audiences):",
};
const noon = (d: string) => new Date(`${d}T12:00:00Z`);
const addDay = (d: string, n: number) => new Date(noon(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);
/** Monday of the week that holds `d` (the weekly-cap week). */
const weekStart = (d: string) => addDay(d, -((noon(d).getUTCDay() + 6) % 7));

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

type Move = { c: Campaign; from: string; to: string; schedule: CampaignSchedule };

/**
 * ADM-24 Send scheduler: campaigns, recurring system sends and season markers by day (dates in UTC).
 * Ramadan days are shaded from `calendar_windows`; a one-shot campaign can be dragged to another day
 * (reschedule route: a non-draft goes back to review) with a collision warning against the caps.
 */
const NotifScheduler = () => {
  const role = useRole();
  // DESIGN reads the calendar but not single campaigns.
  const canReview = canOpenPath(role, "/push-notifications/review");
  const canMove = canPush(role, "reschedule");
  const [month, setMonth] = useState(() => monthOf(new Date()));
  const cal = useLoad(() => fetchSchedule(month), [month]);
  const guard = useLoad(fetchGuardrails);
  const [moving, setMoving] = useState<Move | null>(null);
  const [busy, setBusy] = useState(false);
  // TC-887: real overlap (players in both audiences) for the drop day, from the game.
  const [clash, setClash] = useState<CampaignClash | null>(null);
  const [clashErr, setClashErr] = useState(false);
  useEffect(() => {
    setClash(null);
    setClashErr(false);
    if (!moving) return;
    let live = true;
    fetchCampaignClash(moving.c.id, moving.to)
      .then((r) => live && setClash(r.data.data))
      .catch(() => live && setClashErr(true));
    return () => {
      live = false;
    };
  }, [moving]);

  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => {
    const day = i - lead + 1;
    const inMonth = day >= 1 && day <= days;
    const date = inMonth ? `${month}-${String(day).padStart(2, "0")}` : null;
    return { day, inMonth, date, items: date ? (cal.data?.items ?? []).filter((it) => it.date === date) : [] };
  });
  const shift = (n: number) => setMonth(monthOf(new Date(y, m - 1 + n, 1)));
  const title = first.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const capWeek = (cal.data?.items ?? []).some((i) => i.kind === "cap");
  const ramadan = cal.data?.ramadan;
  const rFrom = ramadan ? toRiyadhInput(ramadan.from).slice(0, 10) : null;
  const rTo = ramadan ? toRiyadhInput(ramadan.to).slice(0, 10) : null;
  const inRamadan = (date: string | null) => !!date && !!rFrom && !!rTo && date >= rFrom && date <= rTo;

  /** A drop: load the campaign, build the shifted window, and ask before it goes back through approval. */
  const drop = async (ref: string, from: string, to: string) => {
    if (from === to) return;
    await attempt(async () => {
      const c = (await fetchCampaign(ref)).data.data;
      if (c.schedule.mode !== "once") throw new Error(COPY.recurring);
      if (!RESCHEDULABLE.includes(c.status)) throw new Error(COPY.notAllowed);
      const sch = c.schedule;
      const schedule: CampaignSchedule = sch.local_time
        ? { ...sch, day: to }
        : { ...sch, at: `${to}T${(sch.at ?? "").slice(11) || "00:00:00.000Z"}` };
      setMoving({ c, from, to, schedule });
    });
  };

  /**
   * Collision preview. TC-887 (Ashish §65): the day's clash comes from the game in players who would
   * get both campaigns (`campaigns/:id/clash`). The weekly line still counts campaigns and says it is
   * an estimate; the campaign-count daily line is only the fallback when the clash call fails.
   */
  const collisions = (): string[] => {
    if (!moving) return [];
    const all = cal.data?.items ?? [];
    const others = all.filter((i) => i.kind === "campaign" && i.ref !== moving.c.id);
    const wk = weekStart(moving.to);
    const inWeek = (i: { date: string }) => i.date >= wk && i.date < addDay(wk, 7);
    const week = others.filter(inWeek).length + 1;
    const day = others.filter((i) => i.date === moving.to).length + 1;
    const gr = guard.data?.guardrails;
    const weekCap = gr ? (all.some((i) => i.kind === "cap" && inWeek(i)) ? gr.weekly_cap_overlap : gr.weekly_cap) : null;
    const out: string[] = [];
    // TC-887: warn on any clash, counted in players who would get both (Notifications caps).
    if (clash) {
      for (const o of clash.campaigns.filter((x) => x.shared_players > 0)) {
        out.push(`Clash: ${o.shared_players} player${o.shared_players === 1 ? "" : "s"} would get both this campaign and ${o.nt} · ${o.name} on ${moving.to}.`);
      }
      if (clash.players_over_daily_cap > 0) {
        out.push(`${clash.players_over_daily_cap} player${clash.players_over_daily_cap === 1 ? "" : "s"} would get more than the daily cap of ${clash.daily_cap} campaign sends on ${moving.to}; the extra sends are capped.`);
      }
      if (clash.uncounted.length) {
        out.push(`Not counted: ${clash.uncounted.join(", ")} cannot be listed yet, so players in it are not in these numbers.`);
      }
    } else if (clashErr && gr && day > gr.daily_cap) {
      out.push(`${COPY.estimate} ${day} campaign sends land on ${moving.to}; the daily cap is ${gr.daily_cap} per player.`);
    } else if (!clashErr && day > 1) {
      out.push("Counting players in both audiences…");
    }
    if (weekCap != null && week > weekCap) {
      out.push(`${COPY.estimate} ${week} campaign sends in the week of ${wk}; the weekly cap is ${weekCap} per player. Players in more than one audience would be capped.`);
    }
    if (inRamadan(moving.to)) out.push(COPY.ramadanDay);
    return out;
  };

  const dragProps = (it: { kind: string; ref?: string; date: string }) => ({
    draggable: canMove && it.kind === "campaign" && !!it.ref,
    onDragStart: (e: React.DragEvent) => e.dataTransfer.setData("text/plain", `sched:${it.ref}:${it.date}`),
  });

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
            <div
              key={i}
              className={`flex min-h-[120px] flex-col gap-1 rounded-sm border p-2 ${inRamadan(c.date) ? "border-violet-300 bg-violet-50" : "border-slate-200"}`}
              title={inRamadan(c.date) ? COPY.ramadan : undefined}
              onDragOver={(e) => {
                if (canMove && c.date) e.preventDefault();
              }}
              onDrop={(e) => {
                const raw = e.dataTransfer.getData("text/plain");
                if (!canMove || !c.date || !raw.startsWith("sched:")) return;
                e.preventDefault();
                const [, ref, from] = raw.split(":");
                void drop(ref, from, c.date);
              }}
            >
              <span className={`font-bold ${c.inMonth ? "" : "text-slate-300"}`}>
                {c.inMonth ? c.day : ""}
                {inRamadan(c.date) && <span className="ml-1 text-[10px] font-semibold uppercase text-violet-700">{COPY.ramadan}</span>}
              </span>
              {c.items.map((it, j) =>
                it.ref && canReview ? (
                  <Link key={j} to={`/push-notifications/review?id=${it.ref}`} {...dragProps(it)} className={`rounded-sm border px-2 py-1 text-xs font-bold ${BAR[it.kind] ?? BAR.marker}`}>{it.label}</Link>
                ) : (
                  <span key={j} {...dragProps(it)} className={`rounded-sm border px-2 py-1 text-xs font-bold ${BAR[it.kind] ?? BAR.marker}`}>{it.label}</span>
                ),
              )}
            </div>
          ))}
        </div>
      </div>
      {capWeek && (
        <Note warn>Drop week and season end overlap in the last week, so the weekly cap is 8 for that week only. Campaigns appear here once scheduled.</Note>
      )}
      {canMove && <Note>{COPY.drag}</Note>}
      <Note>
        {ramadan
          ? `Ramadan ${toRiyadhInput(ramadan.from).slice(0, 10)} → ${toRiyadhInput(ramadan.to).slice(0, 10)} (Riyadh): pushes shift into 19:30–23:30 local${ramadan.geos.length ? ` in ${ramadan.geos.join(", ")}` : ""}.`
          : "Ramadan dates are not set (Guardrails → Ramadan dates)."}
      </Note>
      <ConfirmDialog
        open={!!moving}
        busy={busy}
        confirmLabel="Reschedule"
        title={`Move ${moving?.c.name ?? ""} to ${moving?.to ?? ""}`}
        onClose={() => setMoving(null)}
        onConfirm={async () => {
          if (!moving) return;
          setBusy(true);
          const ok = await attempt(() => rescheduleCampaign(moving.c.id, moving.schedule), "Rescheduled");
          setBusy(false);
          if (ok) {
            setMoving(null);
            void cal.reload();
          }
        }}
      >
        <div className="flex flex-col gap-2">
          <span>From {moving?.from} to {moving?.to}. {moving?.c.status === "draft" ? COPY.draftNote : COPY.reapproval}</span>
          {collisions().map((w) => <Note key={w} warn>{w}</Note>)}
        </div>
      </ConfirmDialog>
    </NotifPage>
  );
};

export default NotifScheduler;
