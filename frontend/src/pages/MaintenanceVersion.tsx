import { useEffect, useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../store/store";
import { STAFF_ROLE_KEYS } from "../lib/access/permissions";
import ReasonDialog from "../components/ui/ReasonDialog";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import { NumberField } from "../features/game-config/components/fields";
import ArabicField from "../features/game-config/components/ArabicField";
import { fromRiyadhInput } from "../features/game-config/datetime";
import type { LocalizedText, MaintenanceCategory } from "../features/game-config/game-config.type";
import {
  cancelMaintenance,
  endMaintenance,
  fetchAppStatus,
  registerRelease,
  scheduleMaintenance,
  startEmergency,
  updateVersionPolicy,
  type AppStatus,
} from "../features/game-config/services/app-status.service";
import {
  apiError,
  formatPushDate,
} from "../features/push-notification/push-notification.type";
import { countText, countsAsOf, useLiveCounts } from "../features/overview/useLiveCounts";
import RingLoader from "../components/common/loader/RingLoader";

const PHASE_COLOR: Record<string, "default" | "info" | "warning" | "error"> = {
  none: "default",
  scheduled: "info",
  warning: "warning",
  active: "error",
};

/** Admin and Live Ops change maintenance and versions (MV-R14). */
const useCanEdit = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const key = STAFF_ROLE_KEYS[role ?? -1];
  return key === "ADMIN" || key === "LIVE_OPS";
};

const MessageFields = ({
  value,
  onChange,
  disabled,
}: {
  value: LocalizedText;
  onChange: (next: LocalizedText) => void;
  disabled: boolean;
}) => (
  <div className="grid gap-2 md:grid-cols-2">
    <TextField size="small" multiline minRows={2} label="Message (English)" value={value.en}
      disabled={disabled} slotProps={{ htmlInput: { maxLength: 500 } }}
      onChange={(event) => onChange({ ...value, en: event.target.value })} />
    <ArabicField label="Message" multiline maxLength={500} value={value.ar} english={value.en}
      disabled={disabled} onChange={(ar) => onChange({ ...value, ar })} />
  </div>
);

/** Board copy for ADM-08a/08b/09 (Admin canvas config master). Phase 1 is English only. */
const COPY = {
  start: "Start · server clock (Riyadh)",
  eta: "Estimated return · server clock (Riyadh), optional",
  seeTitle: "What players see",
  see: [
    { when: "From the lead time", what: "In-game banner with countdown (APP-06)" },
    {
      when: "About 5 min before",
      what: "Sessions warned and can finish · PLAY shows 'New matches paused — maintenance at [TIME]' · Training stays open",
    },
    { when: "At the start", what: "Maintenance screen with your message and return time (APP-05)" },
  ],
  reviewTitle: "Review",
  emergencyTitle: "Emergency maintenance",
  emergencyIntro:
    "Immediate, with no warning. Only for critical security, exploit or backend incidents.",
  emergencyImpact:
    "Every active session is disconnected at once with a clear message (APP-07), then shown the maintenance screen (APP-05). No progress, currency or history is lost.",
  impactTitle: "Impact now",
  impactTiles: [
    { key: "active_sessions", label: "Active sessions" },
    { key: "matches_running", label: "Matches running" },
    { key: "open_custom_rooms", label: "Open Custom rooms" },
  ] as const,
  impactFailed: "Live counts could not be read. You can still start emergency maintenance.",
  categories: ["Security", "Exploit", "Backend incident"] as const,
  categoryNote: "One category per event. Saved in the audit log and shown in Now. Players never see it.",
  versionsSee: [
    { when: "Below minimum", what: "'Update Required', one button 'Update Now' (APP-03)" },
    { when: "Below recommended", what: "Dismissible nudge, once per session (APP-04)" },
    { when: "Latest available", what: "Informational" },
    { when: "Matchmaking", what: "Everyone at or above minimum plays together" },
  ],
  releasesNote: "Soft nudge during the 14-day grace. Security or economy fixes may raise the minimum at once.",
} as const;

type EmergencyCategory = (typeof COPY.categories)[number];

/** Chip label → game `MAINTENANCE_CATEGORIES` value (BF34b #6). */
const CATEGORY_KEY: Record<EmergencyCategory, MaintenanceCategory> = {
  Security: "security",
  Exploit: "exploit",
  "Backend incident": "backend_incident",
};
const categoryLabel = (key: MaintenanceCategory | null | undefined) =>
  COPY.categories.find((name) => CATEGORY_KEY[name] === key) ?? null;

const SeeList = ({ title, rows }: { title: string; rows: readonly { when: string; what: string }[] }) => (
  <div className="flex flex-col gap-1">
    <p className="font-semibold">{title}</p>
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map((row) => (
        <div key={row.when} className="contents">
          <dt className="text-slate-500">{row.when}</dt>
          <dd>{row.what}</dd>
        </div>
      ))}
    </dl>
  </div>
);

type Confirm = { title: string; label: string; body?: ReactNode; run: (reason: string) => Promise<unknown> };

/**
 * ADM-08 Maintenance / Emergency and ADM-09 Versions. Changes go through
 * DriftGame's maintenance and version routes, which keep the window ids,
 * audit every change and push it to players (banner, warning, APP-05/07,
 * update gates).
 */
const MaintenanceVersion = () => {
  const canEdit = useCanEdit();
  const [tab, setTab] = useState(0);
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);

  // ADM-08 forms
  const [startAt, setStartAt] = useState("");
  const [eta, setEta] = useState("");
  const [leadH, setLeadH] = useState<number | null>(null);
  const [message, setMessage] = useState<LocalizedText>({ en: "", ar: null });
  const [emMessage, setEmMessage] = useState<LocalizedText>({ en: "", ar: null });
  const [emEta, setEmEta] = useState("");
  const [emergencyView, setEmergencyView] = useState(false);
  const [category, setCategory] = useState<EmergencyCategory | null>(null);
  const live = useLiveCounts(emergencyView);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [raiseBuild, setRaiseBuild] = useState<number | null>(null);

  // ADM-09 forms
  const [msv, setMsv] = useState<number | null>(null);
  const [recommended, setRecommended] = useState<number | null>(null);
  const [latest, setLatest] = useState<number | null>(null);
  const [android, setAndroid] = useState("");
  const [ios, setIos] = useState("");
  const [releaseBuild, setReleaseBuild] = useState<number | null>(null);

  const load = async () => {
    try {
      const data = (await fetchAppStatus()).data.data;
      setStatus(data);
      const policy = data.version_policy.payload;
      setMsv(policy.msv);
      setRecommended(policy.recommended);
      setLatest(policy.latest);
      setAndroid(policy.store_urls.android ?? "");
      setIos(policy.store_urls.ios ?? "");
      const lead = data.maintenance.payload.banner_lead_s;
      setLeadH(lead === null ? null : Math.round(lead / 3600));
    } catch (error) {
      toast.error(apiError(error));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const submit = async (reason: string) => {
    if (!confirm) return;
    setBusy(true);
    try {
      await confirm.run(reason);
      toast.success("Saved; players get the change now");
      setConfirm(null);
      await load();
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <RingLoader />;
  const state = status.maintenance.state;
  const policy = status.version_policy.payload;
  const scheduledNotStarted = state.kind === "scheduled" && state.phase !== "active";

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <Tabs value={tab} onChange={(_event, next: number) => setTab(next)}>
        <Tab label="Maintenance" />
        <Tab label="App versions" />
        <Tab label="History" />
      </Tabs>

      {!canEdit && (
        <Alert severity="info">Your role can view these settings but not change them.</Alert>
      )}

      {tab === 0 && (
        <>
          <Paper className="p-4 flex flex-wrap justify-between gap-3">
            <div className="flex flex-col gap-1 text-sm">
              <p className="font-semibold text-base">Now</p>
              <div className="flex gap-2 items-center">
                <Chip size="small" color={PHASE_COLOR[state.phase]} label={state.phase} />
                {state.kind && <Chip size="small" variant="outlined" label={state.kind} />}
                {state.kind === "emergency" && categoryLabel(status.maintenance.payload.emergency?.category) && (
                  <Chip size="small" color="error" variant="outlined"
                    label={categoryLabel(status.maintenance.payload.emergency?.category)} />
                )}
              </div>
              {state.start_at && (
                <span>{state.kind === "emergency" ? "Emergency maintenance · since" : "Starts:"} {formatPushDate(state.start_at)}</span>
              )}
              {state.banner_at && <span>Banner from: {formatPushDate(state.banner_at)}</span>}
              {state.eta && <span>Estimated return: {formatPushDate(state.eta)}</span>}
              {state.kind === "emergency" && (
                <span>Started by: {status.maintenance.payload.emergency?.started_by_name ?? "—"}</span>
              )}
              {state.message && <span>Message: {state.message.en}</span>}
            </div>
            {canEdit && (
              <div className="flex flex-col gap-2 items-end">
                {scheduledNotStarted && (
                  <Button variant="outlined" disabled={busy}
                    onClick={() => setConfirm({ title: "Cancel the planned window", label: "Cancel window",
                      run: (reason) => cancelMaintenance(reason) })}>
                    Cancel planned window
                  </Button>
                )}
                {state.phase === "active" && (
                  <Button variant="contained" color="success" disabled={busy}
                    onClick={() => setConfirm({ title: "End maintenance", label: "End maintenance",
                      body: <p className="text-sm">Players can sign in and play again at once.</p>,
                      run: (reason) => endMaintenance(reason) })}>
                    End maintenance
                  </Button>
                )}
              </div>
            )}
          </Paper>

          {!emergencyView ? (
            <>
              <Paper className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap justify-between gap-2 items-center">
                  <p className="font-semibold">Schedule maintenance</p>
                  {canEdit && (
                    <Button color="error" variant="outlined" onClick={() => setEmergencyView(true)}>
                      {COPY.emergencyTitle}
                    </Button>
                  )}
                </div>
                <p className="text-sm text-slate-600">
                  Whole-game maintenance, global only at launch. No progress, currency or history is
                  affected. The window ends only when someone ends it.
                </p>
                <div className="flex flex-wrap gap-3">
                  <TextField type="datetime-local" size="small" label={COPY.start} value={startAt}
                    disabled={!canEdit} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 260 }}
                    onChange={(event) => setStartAt(event.target.value)} />
                  <TextField type="datetime-local" size="small" label={COPY.eta} value={eta}
                    disabled={!canEdit} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 320 }}
                    onChange={(event) => setEta(event.target.value)} />
                  <NumberField label="Banner shows from (hours before)" nullable min={1} max={720} value={leadH}
                    disabled={!canEdit} width={250}
                    helper="Empty = banner from now; at least the 5-minute warning"
                    onChange={setLeadH} />
                </div>
                <MessageFields value={message} onChange={setMessage} disabled={!canEdit} />
              </Paper>

              <div className="grid gap-4 md:grid-cols-2">
                <Paper className="p-4">
                  <SeeList title={COPY.seeTitle} rows={COPY.see} />
                </Paper>
                <Paper className="p-4 flex flex-col gap-3">
                  <p className="font-semibold">{COPY.reviewTitle}</p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    <dt className="text-slate-500">Scope</dt>
                    <dd>Global</dd>
                    <dt className="text-slate-500">Window</dt>
                    <dd>
                      {startAt ? formatPushDate(fromRiyadhInput(startAt)) : "[start]"} –{" "}
                      {eta ? formatPushDate(fromRiyadhInput(eta)) : "[return]"}
                    </dd>
                    <dt className="text-slate-500">Logged</dt>
                    <dd>Who, old → new, when</dd>
                  </dl>
                  {canEdit && (
                    <div className="flex flex-wrap justify-end gap-2">
                      {scheduledNotStarted && (
                        <Button disabled={busy}
                          onClick={() => setConfirm({ title: "Cancel the planned window", label: "Cancel window",
                            run: (reason) => cancelMaintenance(reason) })}>
                          Cancel planned window
                        </Button>
                      )}
                      <Button variant="contained" disabled={busy || !startAt || !message.en.trim()}
                        onClick={() => setConfirm({
                          title: "Schedule maintenance", label: "Schedule",
                          body: <p className="text-sm">Starts {formatPushDate(fromRiyadhInput(startAt))} (server clock, Riyadh).</p>,
                          run: (reason) => scheduleMaintenance({
                            start_at: fromRiyadhInput(startAt),
                            eta: eta ? fromRiyadhInput(eta) : null,
                            message,
                            banner_lead_s: leadH === null ? null : leadH * 3600,
                            reason,
                          }),
                        })}>
                        Schedule
                      </Button>
                    </div>
                  )}
                </Paper>
              </div>
            </>
          ) : (
            <Paper className="p-4 flex flex-col gap-3" sx={{ borderColor: "error.main" }} variant="outlined">
              <div className="flex flex-wrap justify-between gap-2 items-center">
                <p className="font-semibold text-red-700">{COPY.emergencyTitle}</p>
                <Button onClick={() => setEmergencyView(false)}>Back to scheduled maintenance</Button>
              </div>
              <p className="text-sm text-slate-600">{COPY.emergencyIntro}</p>
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-sm">{COPY.impactTitle}</p>
                  <Button size="small" onClick={live.refresh} disabled={live.loading}>Refresh</Button>
                </div>
                <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr))]">
                  {COPY.impactTiles.map(({ key, label }) => (
                    <Paper key={key} variant="outlined" className="p-3">
                      <p className="text-xs text-slate-500">{label}</p>
                      <p className="text-xl font-bold">{countText(live.counts?.totals[key], live.failed)}</p>
                    </Paper>
                  ))}
                </div>
                <p className="text-xs text-slate-500">
                  {live.failed ? COPY.impactFailed : countsAsOf(live.counts)}
                </p>
              </div>
              <Alert severity="warning">{COPY.emergencyImpact}</Alert>
              <div className="flex flex-col gap-1">
                <p className="font-semibold text-sm">Details · Category · stored with the event</p>
                <div className="flex flex-wrap gap-2">
                  {COPY.categories.map((name) => (
                    <Chip key={name} label={name} color={category === name ? "error" : "default"}
                      variant={category === name ? "filled" : "outlined"} clickable={canEdit}
                      onClick={canEdit ? () => setCategory(name) : undefined} />
                  ))}
                </div>
                <p className="text-xs text-slate-500">{COPY.categoryNote}</p>
              </div>
              <TextField type="datetime-local" size="small" label={COPY.eta} value={emEta}
                disabled={!canEdit} sx={{ width: 320 }} slotProps={{ inputLabel: { shrink: true } }}
                onChange={(event) => setEmEta(event.target.value)} />
              <MessageFields value={emMessage} onChange={setEmMessage} disabled={!canEdit} />
              <p className="text-sm text-slate-600">Logged: who, old → new, when.</p>
              {canEdit && (
                <div className="flex justify-end gap-2">
                  <Button onClick={() => setEmergencyView(false)}>Cancel</Button>
                  <Button variant="contained" color="error"
                    disabled={busy || !emMessage.en.trim() || !category}
                    onClick={() => setConfirm({
                      title: "Start emergency maintenance", label: "Take the game down",
                      body: (
                        <div className="flex flex-col gap-2">
                          <p className="text-sm"><b>Category:</b> {category}</p>
                          <Alert severity="error">Every player is disconnected now.</Alert>
                        </div>
                      ),
                      run: (reason) => startEmergency({
                        eta: emEta ? fromRiyadhInput(emEta) : null,
                        message: emMessage,
                        category: CATEGORY_KEY[category!],
                        reason: reason || undefined,
                      }),
                    })}>
                    Start emergency maintenance
                  </Button>
                </div>
              )}
            </Paper>
          )}
        </>
      )}

      {tab === 1 && (
        <>
          <Paper className="p-4 flex flex-col gap-3">
            <div className="flex flex-wrap justify-between gap-2 items-center">
              <p className="font-semibold">Thresholds</p>
              {canEdit && (
                <Button variant="outlined" color="warning" disabled={busy}
                  onClick={() => { setRaiseBuild(latest ?? recommended ?? msv); setRaiseOpen(true); }}>
                  Raise minimum now
                </Button>
              )}
            </div>
            <p className="text-sm text-slate-600">
              Checked at app launch, before sign-in. Never blocks mid-session. The client compares
              its own integer build with these values.
            </p>
            <div className="flex flex-wrap gap-3">
              <NumberField label="Minimum build" nullable min={1} value={msv} disabled={!canEdit}
                onChange={setMsv} helper="Integer build number. Empty = no minimum" />
              <NumberField label="Recommended build" nullable min={1} value={recommended}
                disabled={!canEdit} onChange={setRecommended} helper="Integer build number" />
              <NumberField label="Latest build" nullable min={1} value={latest} disabled={!canEdit}
                onChange={setLatest} helper="Integer build number" />
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <TextField size="small" label="Google Play URL" value={android} disabled={!canEdit}
                helperText="Opened by 'Update Now' on Android"
                onChange={(event) => setAndroid(event.target.value)} />
              <TextField size="small" label="App Store URL" value={ios} disabled={!canEdit}
                helperText="Opened by 'Update Now' on iOS"
                onChange={(event) => setIos(event.target.value)} />
            </div>
            {canEdit && (
              <div className="flex justify-end">
                <Button variant="contained" disabled={busy}
                  onClick={() => setConfirm({
                    title: "Save version gates", label: "Save",
                    body: msv !== policy.msv && msv !== null
                      ? <Alert severity="warning">Builds below {msv} must update at once.</Alert>
                      : undefined,
                    run: (reason) => updateVersionPolicy({
                      msv, recommended, latest,
                      store_urls: { android: android || null, ios: ios || null },
                      reason,
                    }),
                  })}>
                  Save
                </Button>
              </div>
            )}
          </Paper>

          <Paper className="p-4 flex flex-col gap-3">
            <p className="font-semibold">Releases and grace</p>
            <table className="text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-6">Build</th>
                  <th className="py-1 pr-6">Released</th>
                  <th className="py-1">Becomes minimum</th>
                </tr>
              </thead>
              <tbody>
                {policy.releases.length === 0 && (
                  <tr><td className="py-1 text-slate-500" colSpan={3}>No releases registered.</td></tr>
                )}
                {policy.releases.map((release) => (
                  <tr key={release.build} className="border-t border-slate-100">
                    <td className="py-1 pr-6">{release.build}</td>
                    <td className="py-1 pr-6">{formatPushDate(release.released_at)}</td>
                    <td className="py-1">
                      {formatPushDate(new Date(Date.parse(release.released_at) + 14 * 86_400_000))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-sm text-slate-600">{COPY.releasesNote}</p>
            {canEdit && (
              <div className="flex gap-3 items-start">
                <NumberField label="New build in the stores" min={1} value={releaseBuild}
                  nullable onChange={setReleaseBuild} width={220} helper="Becomes latest and recommended" />
                <Button variant="outlined" disabled={busy || !releaseBuild}
                  onClick={() => setConfirm({
                    title: `Register build ${releaseBuild}`, label: "Register",
                    run: (reason) => registerRelease({ build: releaseBuild!, reason }),
                  })}>
                  Register release
                </Button>
              </div>
            )}
          </Paper>
          <Paper className="p-4">
            <SeeList title={COPY.seeTitle} rows={COPY.versionsSee} />
          </Paper>
        </>
      )}

      {tab === 2 && (
        <div className="flex flex-col gap-4">
          <ConfigKeyEditor key="maintenance" configKey="maintenance" title="Maintenance history" />
          <ConfigKeyEditor key="version_policy" configKey="version_policy" title="Version history" />
        </div>
      )}

      <ReasonDialog open={raiseOpen} busy={busy} title="Raise minimum now" confirmLabel="Raise minimum"
        onClose={() => setRaiseOpen(false)}
        onConfirm={(reason) => {
          if (!raiseBuild) {
            toast.error("Enter the new minimum build");
            return;
          }
          setBusy(true);
          updateVersionPolicy({ msv: raiseBuild, reason })
            .then(async () => {
              toast.success("Saved; players get the change now");
              setRaiseOpen(false);
              await load();
            })
            .catch((error) => toast.error(apiError(error)))
            .finally(() => setBusy(false));
        }}>
        <Alert severity="warning">
          For a security or economy fix. Builds below the new minimum must update at once; the
          14-day grace is skipped.
        </Alert>
        <NumberField label="New minimum build" min={1} value={raiseBuild} width={240}
          helper={`Now ${policy.msv ?? "none"}`} onChange={setRaiseBuild} />
      </ReasonDialog>

      <ReasonDialog open={!!confirm} busy={busy} title={confirm?.title ?? ""}
        confirmLabel={confirm?.label ?? "Save"} onClose={() => setConfirm(null)}
        onConfirm={(reason) => void submit(reason)}>
        {confirm?.body}
      </ReasonDialog>
    </div>
  );
};

export default MaintenanceVersion;
