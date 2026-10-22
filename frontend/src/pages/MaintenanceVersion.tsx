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
import { fromLocalInput } from "../features/game-config/datetime";
import type { LocalizedText } from "../features/game-config/game-config.type";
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

  if (!status) return <p className="p-6">Loading…</p>;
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
              </div>
              {state.start_at && <span>Starts: {formatPushDate(state.start_at)}</span>}
              {state.banner_at && <span>Banner from: {formatPushDate(state.banner_at)}</span>}
              {state.eta && <span>Back (ETA): {formatPushDate(state.eta)}</span>}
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

          <Paper className="p-4 flex flex-col gap-3">
            <p className="font-semibold">Schedule maintenance</p>
            <p className="text-sm text-slate-600">
              Players see a banner and countdown, a warning 5 minutes before, and new matches pause
              then. Running matches finish. The window ends only when someone ends it.
            </p>
            <div className="flex flex-wrap gap-3">
              <TextField type="datetime-local" size="small" label="Starts" value={startAt}
                disabled={!canEdit} slotProps={{ inputLabel: { shrink: true } }}
                onChange={(event) => setStartAt(event.target.value)} />
              <TextField type="datetime-local" size="small" label="Back (ETA, optional)" value={eta}
                disabled={!canEdit} slotProps={{ inputLabel: { shrink: true } }}
                onChange={(event) => setEta(event.target.value)} />
              <NumberField label="Banner lead (hours)" nullable min={1} max={720} value={leadH}
                disabled={!canEdit} width={200}
                helper="Empty = banner from now; at least the 5-minute warning"
                onChange={setLeadH} />
            </div>
            <MessageFields value={message} onChange={setMessage} disabled={!canEdit} />
            {canEdit && (
              <div className="flex justify-end">
                <Button variant="contained" disabled={busy || !startAt || !message.en.trim()}
                  onClick={() => setConfirm({
                    title: "Schedule maintenance", label: "Schedule",
                    body: <p className="text-sm">Starts {formatPushDate(fromLocalInput(startAt))}.</p>,
                    run: (reason) => scheduleMaintenance({
                      start_at: fromLocalInput(startAt),
                      eta: eta ? fromLocalInput(eta) : null,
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

          <Paper className="p-4 flex flex-col gap-3" sx={{ borderColor: "error.main" }} variant="outlined">
            <p className="font-semibold text-red-700">Emergency maintenance</p>
            <p className="text-sm text-slate-600">
              Takes the game down now, with no warning. Players in a match see the disconnect
              notice, then the maintenance screen. Say why in the reason (security, exploit,
              backend).
            </p>
            <TextField type="datetime-local" size="small" label="Back (ETA, optional)" value={emEta}
              disabled={!canEdit} sx={{ width: 240 }} slotProps={{ inputLabel: { shrink: true } }}
              onChange={(event) => setEmEta(event.target.value)} />
            <MessageFields value={emMessage} onChange={setEmMessage} disabled={!canEdit} />
            {canEdit && (
              <div className="flex justify-end">
                <Button variant="contained" color="error" disabled={busy || !emMessage.en.trim()}
                  onClick={() => setConfirm({
                    title: "Start emergency maintenance", label: "Take the game down",
                    body: <Alert severity="error">Every player is disconnected now.</Alert>,
                    run: (reason) => startEmergency({
                      eta: emEta ? fromLocalInput(emEta) : null, message: emMessage, reason,
                    }),
                  })}>
                  Start emergency
                </Button>
              </div>
            )}
          </Paper>
        </>
      )}

      {tab === 1 && (
        <>
          <Paper className="p-4 flex flex-col gap-3">
            <p className="font-semibold">Version gates</p>
            <p className="text-sm text-slate-600">
              Builds are the integer build number shared by Android and iOS. Below the minimum
              (MSV) players must update; below recommended they get a soft prompt. A release
              becomes the MSV 14 days after it went live.
            </p>
            <div className="flex flex-wrap gap-3">
              <NumberField label="Minimum (MSV)" nullable min={1} value={msv} disabled={!canEdit}
                onChange={setMsv} helper="Empty = no minimum" />
              <NumberField label="Recommended" nullable min={1} value={recommended}
                disabled={!canEdit} onChange={setRecommended} helper=" " />
              <NumberField label="Latest" nullable min={1} value={latest} disabled={!canEdit}
                onChange={setLatest} helper=" " />
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <TextField size="small" label="Google Play URL" value={android} disabled={!canEdit}
                onChange={(event) => setAndroid(event.target.value)} />
              <TextField size="small" label="App Store URL" value={ios} disabled={!canEdit}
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
            <p className="font-semibold">Releases</p>
            <table className="text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-6">Build</th>
                  <th className="py-1 pr-6">Live since</th>
                  <th className="py-1">Becomes the MSV</th>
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
        </>
      )}

      {tab === 2 && (
        <div className="flex flex-col gap-4">
          <ConfigKeyEditor key="maintenance" configKey="maintenance" title="Maintenance history" />
          <ConfigKeyEditor key="version_policy" configKey="version_policy" title="Version history" />
        </div>
      )}

      <ReasonDialog open={!!confirm} busy={busy} title={confirm?.title ?? ""}
        confirmLabel={confirm?.label ?? "Save"} onClose={() => setConfirm(null)}
        onConfirm={(reason) => void submit(reason)}>
        {confirm?.body}
      </ReasonDialog>
    </div>
  );
};

export default MaintenanceVersion;
