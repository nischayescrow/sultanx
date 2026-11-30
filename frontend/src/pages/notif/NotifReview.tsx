import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { canPush } from "../../features/push-notification/push-access";
import { formatPushDate } from "../../features/push-notification/push-notification.type";
import {
  Badge,
  Kv,
  LoadState,
  NotifPage,
  PageHeader,
  Panel,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole, useUserId } from "../../features/notif/notifHooks";
import {
  approveCampaign,
  fetchCampaign,
  fetchCampaigns,
  fetchSegments,
  requestChanges,
} from "../../features/notif/services/notif.service";
import { STATUS_LABEL, lintTicks, sendWindowText, type Campaign } from "../../features/notif/notif.type";

/** ADM-22b Review & approve: copy, linter, audience and the LEAD sign-off with a password re-check (2 at 100k+). */
const NotifReview = () => {
  const [params, setParams] = useSearchParams();
  const id = params.get("id");
  const role = useRole();
  const canApprove = canPush(role, "approve");
  const me = useUserId();
  const queue = useLoad(() => fetchCampaigns({ status: "in_review", limit: 100 }));
  const segments = useLoad(fetchSegments);
  const [loaded, setC] = useState<Campaign | null>(null);
  const [comment, setComment] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const load = (cid: string) => attempt(async () => setC((await fetchCampaign(cid)).data.data));
  useEffect(() => {
    if (id) void load(id);
  }, [id]);
  const c = loaded?.id === id ? loaded : null;

  const list = queue.data ?? [];
  const seg = segments.data?.find((s) => s.id === c?.segment_id);
  // A 100k+ campaign needs a second, different approver; the first one cannot approve again.
  const approvedByMe = !!c && c.approvals.some((a) => a.by === me);

  const act = async (approve: boolean) => {
    if (!c) return;
    setBusy(true);
    const ok = await attempt(
      () => (approve ? approveCampaign(c.id, password, comment.trim() || null) : requestChanges(c.id, comment.trim())),
      approve ? "Approved" : "Sent back to the author",
    );
    setBusy(false);
    if (ok) {
      setPassword("");
      setComment("");
      void load(c.id);
      void queue.reload();
    }
  };

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Campaigns"
        crumbTo="/push-notifications"
        title={`Review · ${c?.name ?? "[CAMPAIGN]"}`}
        sub={c ? `${c.nt} · ${STATUS_LABEL[c.status]} · updated ${formatPushDate(c.updated_at)}` : "Pick a campaign waiting for review."}
        actions={
          <TextField select size="small" label="In review" sx={{ minWidth: 320 }} value={id && list.some((x) => x.id === id) ? id : ""}
            onChange={(e) => setParams({ id: e.target.value })}>
            {list.length === 0 && <MenuItem value="" disabled>Nothing waiting</MenuItem>}
            {list.map((x) => <MenuItem key={x.id} value={x.id}>{x.nt} · {x.name}</MenuItem>)}
          </TextField>
        }
      />
      <LoadState of={queue} what="the review queue" />
      <LoadState of={segments} what="segments" />
      {c && (
        <div className="flex flex-col gap-4">
          {c.copies.map((copy) => (
            <Panel key={copy.variant} label={`Copy · variant ${copy.variant}`}>
              <Kv k="Title" v={copy.title_en} />
              <Kv k="Body" v={copy.body_en} />
              <Kv k="Button" v={copy.cta_en} />
              {Object.entries(c.vars ?? {}).map(([k, v]) => <Kv key={k} k={k} v={v || <Tbd>[{k.toUpperCase()}]</Tbd>} />)}
              <Kv k="Deep link" v={c.deeplink ?? "—"} />
              {copy.title_ar && <Kv k="Arabic" v={<span dir="rtl">{copy.title_ar} · {copy.body_ar}</span>} />}
            </Panel>
          ))}
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))] items-start">
            <Panel label="Linter">
              <ul className="flex flex-col gap-2">
                {lintTicks(c.lint, c.copies).map((t) => (
                  <li key={t.text} className={t.tone === "ok" ? "text-emerald-700" : "text-cyan-800"}>
                    {t.tone === "ok" ? "✓" : "ⓘ"} {t.text}
                  </li>
                ))}
                {(c.lint ?? []).filter((l) => l.level === "error").map((l, i) => (
                  <li key={i} className="text-red-700">✕ {l.message}</li>
                ))}
              </ul>
            </Panel>
            <Panel label="Audience">
              <Kv k="Audience" v={(c.audience ?? c.audience_size)?.toLocaleString() ?? <Tbd>[N]</Tbd>} />
              <Kv k="Eligible" v={seg ? seg.logic : c.segment_id} />
              <Kv k="Send window" v={sendWindowText(c.schedule)} />
              <Kv k="Holdout" v={`${c.holdout_percent}% · permanent`} />
              <Kv k="A/B split" v={c.exp_id ? `${c.exp_id} (LY-05 assignment)` : c.split_percent != null ? `B ${c.split_percent}%` : "Off"} />
              <Kv k="Cost estimate" v={<Tbd>[COST]</Tbd>} />
            </Panel>
            <Panel label="Approval" tone="hi" right={<Badge tone="acc">{c.approvals_needed} needed{c.approvals_needed > 1 ? " · 100k+" : ""}</Badge>}>
              {Array.from({ length: c.approvals_needed }, (_, i) => {
                const a = c.approvals[i];
                return <Kv key={i} k={`${i + 1} · ${a ? `staff ${a.by.slice(-6)}` : "[APPROVER]"}`} v={a ? `Approved ${formatPushDate(a.at)}` : <Tbd>Waiting</Tbd>} />;
              })}
              {c.review_comment && <Kv k="Last comment" v={c.review_comment} />}
              <TextField size="small" label="Comment" multiline minRows={2} value={comment} onChange={(e) => setComment(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 500 } }} />
              <TextField size="small" type="password" label="Confirm with your password" value={password} autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button variant="contained" disabled={!canApprove || busy || !password || c.status !== "in_review" || approvedByMe} onClick={() => void act(true)}>
                  {approvedByMe ? "You approved" : "Approve"}
                </Button>
                <Button variant="outlined" disabled={!canApprove || busy || !comment.trim() || c.status !== "in_review"} onClick={() => void act(false)}>Request changes</Button>
              </div>
            </Panel>
          </div>
        </div>
      )}
    </NotifPage>
  );
};

export default NotifReview;
