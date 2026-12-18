import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import { canPush } from "../../features/push-notification/push-access";
import CampaignList from "../../features/notif/components/CampaignList";
import {
  Badge,
  Kv,
  LoadState,
  Note,
  NotifPage,
  PageHeader,
  Panel,
  PhonePreview,
  Tbd,
} from "../../features/notif/components/NotifUi";
import ScheduleFields from "../../features/notif/components/ScheduleFields";
import { attempt, useLoad, useRole } from "../../features/notif/notifHooks";
import {
  createCampaign,
  fetchCampaign,
  fetchCampaignExperiments,
  fetchCapsPreview,
  fetchCatalog,
  fetchSegments,
  fetchTemplates,
  submitCampaign,
  updateCampaign,
} from "../../features/notif/services/notif.service";
import {
  CAPS_NOTE_DEFAULT,
  CAPS_NOTE_NT021,
  fillVars,
  STATUS_LABEL,
  type Campaign,
  type CampaignBody,
  type CampaignSchedule,
  type CapsPreview,
  type NotifTemplate,
} from "../../features/notif/notif.type";

const EMPTY: CampaignBody = {
  name: "",
  nt: "",
  variants: ["A"],
  split_percent: null,
  exp_id: null,
  holdout_percent: 5,
  vars: {},
  deeplink: null,
  segment_id: "",
  schedule: { mode: "once", local_time: true, at: null, day: null, slot: null, repeat: null, weekday: null, until: null },
};

/**
 * ADM-22a Campaign builder: bound to the NT catalog; copy comes from the approved templates (or the GDD
 * copy). Caps, quiet hours and dedupe are enforced by DriftGame's send service; this page previews them.
 * BF14: an optional LY-05 experiment (EX-034 NT-010 / EX-035 NT-023, AB Testing #19) replaces the A/B
 * split: each Captain's arm comes from the experiment's assignment. The list is the game's experiment
 * registry (`ab` config), which the M26 experiment screens edit.
 */
const NotifCampaign = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get("id");
  const role = useRole();

  const catalog = useLoad(fetchCatalog);
  const segments = useLoad(fetchSegments);
  const experiments = useLoad(fetchCampaignExperiments);
  const [form, setForm] = useState<CampaignBody>(EMPTY);
  const [id, setId] = useState<string | null>(editId);
  /** The campaign behind `?id=`: only a draft can be edited (the game rejects the rest). */
  const [loaded, setLoaded] = useState<Campaign | null>(null);
  const [templates, setTemplates] = useState<NotifTemplate[]>([]);
  const [capsState, setCaps] = useState<CapsPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [listVersion, setListVersion] = useState(0);
  const canEdit = canPush(role, "writeCampaign") && (!loaded || loaded.status === "draft");

  const items = (catalog.data ?? []).filter((i) => i.campaignable && i.push);
  const item = items.find((i) => i.id === form.nt) ?? null;

  // Follows `?id=`: the list's Edit opens a draft here, "New campaign" clears it.
  const [shownId, setShownId] = useState(editId);
  if (shownId !== editId) {
    setShownId(editId);
    setId(editId);
    setLoaded(null);
    if (!editId) setForm(EMPTY);
  }

  useEffect(() => {
    if (!editId) return;
    void attempt(async () => {
      const c = (await fetchCampaign(editId)).data.data;
      setLoaded(c);
      setForm({
        name: c.name,
        nt: c.nt,
        variants: c.copies.map((x) => x.variant),
        split_percent: c.split_percent,
        exp_id: c.exp_id ?? null,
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
  /** SX-56: what shows before the caps preview is in (no segment yet, or still loading / not read). */
  const capsGap = form.segment_id ? "—" : "Pick a segment";

  const copyA = variants.get(form.variants[0]);
  const set = (patch: Partial<CampaignBody>) => setForm((f) => ({ ...f, ...patch }));
  const setSchedule = (patch: Partial<CampaignSchedule>) => setForm((f) => ({ ...f, schedule: { ...f.schedule, ...patch } }));
  const split = form.variants.length === 2;
  /** BF14: the campaign tests for this NT, and the one picked. */
  const tests = (experiments.data ?? []).filter((x) => x.nt === form.nt);
  const test = form.exp_id ? (experiments.data ?? []).find((x) => x.exp_id === form.exp_id) ?? null : null;
  const testVariants = test ? test.variants.map((v) => v.id) : [];
  const missingCopy = testVariants.filter((v) => !variants.has(v));
  const pickTest = (expId: string) => {
    const t = tests.find((x) => x.exp_id === expId);
    if (!t) return set({ exp_id: null, variants: [form.variants[0]], split_percent: null });
    // Control first: its copy is what Captains outside the test get (and the preview shows).
    const ids = [...t.variants].sort((a, b) => Number(b.control) - Number(a.control)).map((v) => v.id);
    set({ exp_id: t.exp_id, variants: ids, split_percent: null });
  };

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
    setListVersion((v) => v + 1);
    if (ok && submit && savedId) navigate(`/push-notifications/review?id=${savedId}`);
    // A new draft keeps its id in the URL, so it can be reopened from the list or a reload.
    else if (ok && savedId && savedId !== editId) navigate(`/push-notifications?id=${savedId}`, { replace: true });
  };

  const ready = !!form.nt && !!form.segment_id && !!copyA && (!form.exp_id || (!!test && missingCopy.length === 0));

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Campaign builder"
        title={id ? `Edit campaign${loaded && loaded.status !== "draft" ? ` · ${STATUS_LABEL[loaded.status]}` : ""}` : "New campaign"}
        sub="Bound to the NT catalog. Caps, quiet hours and dedupe are enforced by the send service; this panel previews them."
        actions={
          <>
            {id && <Button disabled={busy} onClick={() => navigate("/push-notifications")}>New campaign</Button>}
            <Button variant="outlined" disabled={!canEdit || busy || !ready} onClick={() => void save(false)}>Save draft</Button>
            <Button variant="contained" disabled={!canEdit || busy || !ready} onClick={() => void save(true)}>Submit for review</Button>
          </>
        }
      />
      <LoadState of={catalog} what="the NT catalog" />
      <LoadState of={segments} what="segments" />
      <CampaignList activeId={id} refresh={listVersion} />
      {loaded?.status === "draft" && loaded.review_comment && <Note warn>Changes requested: {loaded.review_comment}</Note>}
      {loaded && loaded.status !== "draft" && (
        <Note>Only drafts can be edited. Use Reschedule or Cancel in the list, or open it on Review.</Note>
      )}
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex-[2_1_560px] min-w-0 flex flex-col gap-4">
          <Panel label="Message">
            <div className="flex flex-wrap gap-3">
              <TextField select size="small" label="Notification type" sx={{ minWidth: 320 }} value={form.nt}
                disabled={!canEdit} onChange={(e) => set({ nt: e.target.value, variants: ["A"], split_percent: null, exp_id: null, vars: {} })}>
                {items.map((i) => (
                  <MenuItem key={i.id} value={i.id}>{i.id} · {i.name}</MenuItem>
                ))}
              </TextField>
              <TextField select size="small" label="Template · variant" sx={{ minWidth: 260 }} value={variants.has(form.variants[0]) ? form.variants[0] : ""}
                disabled={!canEdit || !variants.size || !!form.exp_id} onChange={(e) => set({ variants: [e.target.value, ...form.variants.slice(1)] })}>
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

          <Panel label="Audience" right={caps?.audience != null ? <b>{caps.audience.toLocaleString()} players</b> : <Tbd>{caps ? "Not counted yet" : capsGap}</Tbd>}>
            <TextField select size="small" label="Segment" sx={{ maxWidth: 520 }} value={form.segment_id} disabled={!canEdit}
              onChange={(e) => set({ segment_id: e.target.value })}>
              {(segments.data ?? []).map((s) => (
                <MenuItem key={s.id} value={s.id} disabled={!s.available}>
                  {s.id} · {s.name}{s.available ? "" : " (not targetable yet)"}
                </MenuItem>
              ))}
            </TextField>
            <div className="flex flex-wrap items-center gap-3">
              <TextField select size="small" label="Experiment (optional)" sx={{ minWidth: 320 }} value={form.exp_id ?? ""}
                disabled={!canEdit || (!tests.length && !form.exp_id)}
                helperText={!form.nt ? "Pick a notification type first" : tests.length ? undefined : "No LY-05 test for this type"}
                onChange={(e) => pickTest(e.target.value)}>
                <MenuItem value="">None · campaign A/B split</MenuItem>
                {tests.map((t) => (
                  <MenuItem key={t.exp_id} value={t.exp_id} disabled={!t.in_registry}>
                    {t.exp_id}{t.name ? ` · ${t.name}` : ""}{t.in_registry ? ` · ${t.state}` : " (not in the experiment registry yet)"}
                  </MenuItem>
                ))}
              </TextField>
            </div>
            <LoadState of={experiments} what="experiments" />
            {form.exp_id && (
              <Note warn={!test || missingCopy.length > 0}>
                {test
                  ? <>
                      Split by {test.exp_id} (LY-05): each Captain keeps the arm the experiment assigns
                      ({test.variants.map((v) => `${v.id}${v.control ? " control" : ""} ${v.weight_bp / 100}%`).join(" · ")};
                      in test: {(test.traffic_bp ?? 0) / 100}% · {test.state}). Captains outside the test get the control copy.
                      Global-holdout Captains get nothing and are logged as exposed at the first send.
                      {test.state !== "running" && " Until the experiment runs, everyone gets the control copy and nobody is exposed."}
                      {missingCopy.length > 0 && ` Variant ${missingCopy.join(", ")} has no approved template and no GDD copy.`}
                    </>
                  : `${form.exp_id} is not a campaign test for this type.`}
              </Note>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-slate-600">A/B split</span>
              <ToggleButtonGroup size="small" exclusive value={split ? "on" : "off"} disabled={!canEdit || !!form.exp_id}
                onChange={(_, v) => v && set(v === "on" ? { variants: [form.variants[0], form.variants[0] === "A" ? "B" : "A"], split_percent: 50 } : { variants: [form.variants[0]], split_percent: null })}>
                <ToggleButton value="off">Off</ToggleButton>
                <ToggleButton value="on">Split</ToggleButton>
              </ToggleButtonGroup>
              {split && !form.exp_id && (
                <>
                  <TextField select size="small" label="Variant B" value={variants.has(form.variants[1]) ? form.variants[1] : ""} sx={{ minWidth: 140 }}
                    onChange={(e) => set({ variants: [form.variants[0], e.target.value] })}>
                    {[...variants.keys()].filter((v) => v !== form.variants[0]).map((v) => <MenuItem key={v} value={v}>{v}</MenuItem>)}
                  </TextField>
                  {/* The game's split_percent is variant B's share of the audience. */}
                  <TextField size="small" type="number" label="B share %" sx={{ width: 120 }} value={form.split_percent ?? 50}
                    slotProps={{ htmlInput: { min: 1, max: 99 } }} onChange={(e) => set({ split_percent: Number(e.target.value) || 50 })} />
                </>
              )}
              <span className="flex-1" />
              <Badge>{form.holdout_percent}% holdout · permanent</Badge>
            </div>
          </Panel>

          <Panel label="Schedule">
            <ScheduleFields schedule={form.schedule} disabled={!canEdit} onChange={setSchedule}
              slotHelper={item ? `${item.id} slot, chosen by admin` : undefined} />
          </Panel>
        </div>

        <div className="flex-[1_1_400px] min-w-0 flex flex-col gap-4">
          <Panel label="Preview">
            <PhonePreview pushes={[{ title: copyA ? fillVars(copyA.title, form.vars) : "", body: copyA ? fillVars(copyA.body, form.vars) : "" }]} />
          </Panel>
          <Panel label="Caps preview">
            <Kv k="Audience average" v={caps?.avg_pushes_per_day != null ? `${caps.avg_pushes_per_day} pushes / day` : <Tbd>{caps ? "Not counted yet" : capsGap}</Tbd>} />
            <Kv k="Caps" v={caps ? `${caps.caps.daily} / day · ${caps.caps.weekly} / week · ${caps.caps.fatigued} fatigued` : <Tbd>{capsGap}</Tbd>} />
            <Kv k={caps ? `Quiet hours ${caps.quiet_hours.start}–${caps.quiet_hours.end}` : "Quiet hours"} v={caps ? "Sends shift past quiet hours" : <Tbd>{capsGap}</Tbd>} />
            <p className="text-sm text-slate-500">
              {form.nt === "NT-021" ? CAPS_NOTE_NT021 : CAPS_NOTE_DEFAULT}
            </p>
          </Panel>
        </div>
      </div>
    </NotifPage>
  );
};


export default NotifCampaign;
