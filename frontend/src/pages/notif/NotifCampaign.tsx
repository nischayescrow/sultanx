import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import { Toggle } from "../../features/game-config/components/fields";
import { canPush } from "../../features/push-notification/push-access";
import {
  Badge,
  Kv,
  NotifPage,
  PageHeader,
  Panel,
  PhonePreview,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole } from "../../features/notif/notifHooks";
import {
  createCampaign,
  fetchCampaign,
  fetchCapsPreview,
  fetchCatalog,
  fetchSegments,
  fetchTemplates,
  submitCampaign,
  updateCampaign,
} from "../../features/notif/services/notif.service";
import {
  fillVars,
  type CampaignBody,
  type CampaignSchedule,
  type CapsPreview,
  type NotifTemplate,
} from "../../features/notif/notif.type";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const EMPTY: CampaignBody = {
  name: "",
  nt: "",
  variants: ["A"],
  split_percent: null,
  holdout_percent: 5,
  vars: {},
  deeplink: null,
  segment_id: "",
  schedule: { mode: "once", local_time: true, at: null, day: null, slot: null, repeat: null, weekday: null, until: null },
};

/**
 * ADM-22a Campaign builder: bound to the NT catalog; copy comes from the approved templates (or the GDD
 * copy). Caps, quiet hours and dedupe are enforced by DriftGame's send service; this page previews them.
 */
const NotifCampaign = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get("id");
  const role = useRole();
  const canEdit = canPush(role, "writeCampaign");

  const catalog = useLoad(fetchCatalog);
  const segments = useLoad(fetchSegments);
  const [form, setForm] = useState<CampaignBody>(EMPTY);
  const [id, setId] = useState<string | null>(editId);
  const [templates, setTemplates] = useState<NotifTemplate[]>([]);
  const [capsState, setCaps] = useState<CapsPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const items = (catalog.data ?? []).filter((i) => i.campaignable && i.push);
  const item = items.find((i) => i.id === form.nt) ?? null;

  useEffect(() => {
    if (!editId) return;
    void attempt(async () => {
      const c = (await fetchCampaign(editId)).data.data;
      setForm({
        name: c.name,
        nt: c.nt,
        variants: c.copies.map((x) => x.variant),
        split_percent: c.split_percent,
        holdout_percent: c.holdout_percent,
        vars: c.vars ?? {},
        deeplink: null,
        segment_id: c.segment_id,
        schedule: c.schedule,
      });
    });
  }, [editId]);

  useEffect(() => {
    if (form.nt) void attempt(async () => setTemplates((await fetchTemplates(form.nt)).data.data));
  }, [form.nt]);

  useEffect(() => {
    if (form.segment_id) void attempt(async () => setCaps((await fetchCapsPreview(form.segment_id)).data.data));
  }, [form.segment_id]);

  /** Variants with copy: approved English templates, else the GDD copy. */
  const variants = new Map<string, { title: string; body: string; from: string }>();
  for (const v of item?.variants ?? []) variants.set(v.variant, { title: v.title, body: v.body, from: "GDD copy" });
  for (const t of templates)
    if (t.nt === form.nt && t.locale === "en" && t.status === "approved")
      variants.set(t.variant, { title: t.title, body: t.body, from: `template v${t.version}` });
  const caps = capsState?.segment_id === form.segment_id ? capsState : null;

  const copyA = variants.get(form.variants[0]);
  const set = (patch: Partial<CampaignBody>) => setForm((f) => ({ ...f, ...patch }));
  const setSchedule = (patch: Partial<CampaignSchedule>) => setForm((f) => ({ ...f, schedule: { ...f.schedule, ...patch } }));
  const split = form.variants.length === 2;

  const save = async (submit: boolean) => {
    setBusy(true);
    let savedId = id;
    const ok = await attempt(async () => {
      const body = { ...form, name: form.name.trim() || `${form.nt} campaign` };
      const res = savedId ? await updateCampaign(savedId, body) : await createCampaign(body);
      savedId = res.data.data.id;
      setId(savedId);
      if (submit) await submitCampaign(savedId);
    }, submit ? "Submitted for review" : "Draft saved");
    setBusy(false);
    if (ok && submit && savedId) navigate(`/push-notifications/review?id=${savedId}`);
  };

  const ready = !!form.nt && !!form.segment_id && !!copyA;

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Campaign builder"
        title={id ? "Edit campaign" : "New campaign"}
        sub="Bound to the NT catalog. Caps, quiet hours and dedupe are enforced by the send service; this panel previews them."
        actions={
          <>
            <Button variant="outlined" disabled={!canEdit || busy || !ready} onClick={() => void save(false)}>Save draft</Button>
            <Button variant="contained" disabled={!canEdit || busy || !ready} onClick={() => void save(true)}>Submit for review</Button>
          </>
        }
      />
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex-[2_1_560px] min-w-0 flex flex-col gap-4">
          <Panel label="Message">
            <div className="flex flex-wrap gap-3">
              <TextField select size="small" label="Notification type" sx={{ minWidth: 320 }} value={form.nt}
                disabled={!canEdit} onChange={(e) => set({ nt: e.target.value, variants: ["A"], split_percent: null, vars: {} })}>
                {items.map((i) => (
                  <MenuItem key={i.id} value={i.id}>{i.id} · {i.name}</MenuItem>
                ))}
              </TextField>
              <TextField select size="small" label="Template · variant" sx={{ minWidth: 260 }} value={variants.has(form.variants[0]) ? form.variants[0] : ""}
                disabled={!canEdit || !variants.size} onChange={(e) => set({ variants: [e.target.value, ...form.variants.slice(1)] })}>
                {[...variants.entries()].map(([v, c]) => (
                  <MenuItem key={v} value={v}>{v} · {c.from}</MenuItem>
                ))}
              </TextField>
              <TextField size="small" label="Campaign name" sx={{ minWidth: 260 }} value={form.name} disabled={!canEdit}
                onChange={(e) => set({ name: e.target.value })} slotProps={{ htmlInput: { maxLength: 120 } }} />
            </div>
            {item && item.variables.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {item.variables.map((v) => (
                  <TextField key={v} size="small" label={v} value={form.vars[v] ?? ""} disabled={!canEdit}
                    onChange={(e) => set({ vars: { ...form.vars, [v]: e.target.value } })} slotProps={{ htmlInput: { maxLength: 120 } }} />
                ))}
              </div>
            )}
            {item && <span className="text-sm text-slate-500">Deep link {item.deeplink} · {item.priority}{item.cap_exempt ? " · transactional" : ""}</span>}
          </Panel>

          <Panel label="Audience" right={caps?.audience != null ? <b>{caps.audience.toLocaleString()} players</b> : <Tbd>[N] players</Tbd>}>
            <TextField select size="small" label="Segment" sx={{ maxWidth: 520 }} value={form.segment_id} disabled={!canEdit}
              onChange={(e) => set({ segment_id: e.target.value })}>
              {(segments.data ?? []).map((s) => (
                <MenuItem key={s.id} value={s.id} disabled={!s.available}>
                  {s.id} · {s.name}{s.available ? "" : " (not targetable yet)"}
                </MenuItem>
              ))}
            </TextField>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-slate-600">A/B split</span>
              <ToggleButtonGroup size="small" exclusive value={split ? "on" : "off"} disabled={!canEdit}
                onChange={(_, v) => v && set(v === "on" ? { variants: [form.variants[0], form.variants[0] === "A" ? "B" : "A"], split_percent: 50 } : { variants: [form.variants[0]], split_percent: null })}>
                <ToggleButton value="off">Off</ToggleButton>
                <ToggleButton value="on">Split</ToggleButton>
              </ToggleButtonGroup>
              {split && (
                <>
                  <TextField select size="small" label="Variant B" value={variants.has(form.variants[1]) ? form.variants[1] : ""} sx={{ minWidth: 140 }}
                    onChange={(e) => set({ variants: [form.variants[0], e.target.value] })}>
                    {[...variants.keys()].filter((v) => v !== form.variants[0]).map((v) => <MenuItem key={v} value={v}>{v}</MenuItem>)}
                  </TextField>
                  <TextField size="small" type="number" label="A share %" sx={{ width: 120 }} value={form.split_percent ?? 50}
                    slotProps={{ htmlInput: { min: 1, max: 99 } }} onChange={(e) => set({ split_percent: Number(e.target.value) || 50 })} />
                </>
              )}
              <span className="flex-1" />
              <Badge>{form.holdout_percent}% holdout · permanent</Badge>
            </div>
          </Panel>

          <Panel label="Schedule">
            <div className="flex flex-wrap items-center gap-3">
              <ToggleButtonGroup size="small" exclusive value={form.schedule.mode} disabled={!canEdit}
                onChange={(_, v) => v && setSchedule(v === "recurring" ? { mode: v, repeat: "weekly", weekday: 1 } : { mode: v, repeat: null, weekday: null, until: null })}>
                <ToggleButton value="once">One-shot</ToggleButton>
                <ToggleButton value="recurring">Recurring</ToggleButton>
              </ToggleButtonGroup>
              <Toggle label="Player local time" checked={form.schedule.local_time} disabled={!canEdit || form.schedule.mode === "recurring"}
                onChange={(on) => setSchedule({ local_time: on })} />
            </div>
            <div className="flex flex-wrap gap-3">
              {form.schedule.mode === "once" && !form.schedule.local_time ? (
                <TextField size="small" type="datetime-local" label="Send at (your time)" slotProps={{ inputLabel: { shrink: true } }}
                  value={form.schedule.at ? toLocal(form.schedule.at) : ""} disabled={!canEdit}
                  onChange={(e) => setSchedule({ at: e.target.value ? new Date(e.target.value).toISOString() : null })} />
              ) : (
                <>
                  {form.schedule.mode === "once" ? (
                    <TextField size="small" type="date" label="Day" slotProps={{ inputLabel: { shrink: true } }} value={form.schedule.day ?? ""}
                      disabled={!canEdit} onChange={(e) => setSchedule({ day: e.target.value || null })} />
                  ) : (
                    <>
                      <TextField select size="small" label="Repeat" sx={{ width: 140 }} value={form.schedule.repeat ?? "weekly"}
                        disabled={!canEdit} onChange={(e) => setSchedule({ repeat: e.target.value as "daily" | "weekly", weekday: e.target.value === "weekly" ? form.schedule.weekday ?? 1 : null })}>
                        <MenuItem value="daily">Daily</MenuItem>
                        <MenuItem value="weekly">Weekly</MenuItem>
                      </TextField>
                      {form.schedule.repeat === "weekly" && (
                        <TextField select size="small" label="Weekday" sx={{ width: 140 }} value={form.schedule.weekday ?? 1}
                          disabled={!canEdit} onChange={(e) => setSchedule({ weekday: Number(e.target.value) })}>
                          {WEEKDAYS.map((d, i) => <MenuItem key={d} value={i + 1}>{d}</MenuItem>)}
                        </TextField>
                      )}
                      <TextField size="small" type="date" label="Until" slotProps={{ inputLabel: { shrink: true } }} value={form.schedule.until ?? ""}
                        disabled={!canEdit} onChange={(e) => setSchedule({ until: e.target.value || null })} />
                    </>
                  )}
                  <TextField size="small" type="time" label="Slot · local" slotProps={{ inputLabel: { shrink: true } }} value={form.schedule.slot ?? ""}
                    disabled={!canEdit} helperText={item ? `${item.id} slot, chosen by admin` : " "}
                    onChange={(e) => setSchedule({ slot: e.target.value || null })} />
                </>
              )}
            </div>
          </Panel>
        </div>

        <div className="flex-[1_1_400px] min-w-0 flex flex-col gap-4">
          <Panel label="Preview">
            <PhonePreview pushes={[{ title: copyA ? fillVars(copyA.title, form.vars) : "", body: copyA ? fillVars(copyA.body, form.vars) : "" }]} />
          </Panel>
          <Panel label="Caps preview">
            <Kv k="Audience average" v={caps?.avg_pushes_per_day != null ? `${caps.avg_pushes_per_day} pushes / day` : <Tbd>[N] pushes / day</Tbd>} />
            <Kv k="Caps" v={caps ? `${caps.caps.daily} / day · ${caps.caps.weekly} / week · ${caps.caps.fatigued} fatigued` : <Tbd>[CAPS]</Tbd>} />
            <Kv k={`Quiet hours ${caps ? `${caps.quiet_hours.start}–${caps.quiet_hours.end}` : ""}`} v={caps ? "Sends shift past quiet hours" : <Tbd>[STATE]</Tbd>} />
            <p className="text-sm text-slate-500">
              One push wins each 4-hour slot by priority: a lower-priority send in the same slot moves to the next one.
            </p>
          </Panel>
        </div>
      </div>
    </NotifPage>
  );
};

/** ISO → `datetime-local` value in the browser's time zone. */
function toLocal(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default NotifCampaign;
