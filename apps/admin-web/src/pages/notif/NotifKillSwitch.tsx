import { useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Toggle } from "../../features/game-config/components/fields";
import { canPush } from "../../features/push-notification/push-access";
import {
  Badge,
  LoadState,
  NotifPage,
  PageHeader,
  Panel,
  Table,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole } from "../../features/notif/notifHooks";
import { fetchKillSwitch, setKillSwitch } from "../../features/notif/services/notif.service";
import { CATEGORY_LABEL } from "../../features/notif/notif.type";

/** Board line (reply #24). Copy only: the Live Ops manager email is backend NEW-5; the page sends nothing. */
const KILL_NOTE = "Audit log + email to Live Ops manager.";

/**
 * ADM-26 Kill switch: the global and per-category flags (`notif` key), checked before every send batch.
 * ADMIN only, password re-check and a reason; a global stop also pauses running campaigns. Audited.
 */
const NotifKillSwitch = () => {
  const role = useRole();
  const allowed = canPush(role, "emergency");
  const state = useLoad(fetchKillSwitch);
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Nothing can be flipped until the real flags are loaded (no guessing "Sending").
  const ready = allowed && !busy && !!state.data && !!reason.trim() && !!password;

  const flip = async (scope: string, enabled: boolean) => {
    setBusy(true);
    const ok = await attempt(async () => {
      const res = await setKillSwitch({ scope, enabled, reason: reason.trim(), password });
      state.setData(res.data.data);
    }, enabled ? "Sending is on" : "Sending stopped");
    setBusy(false);
    if (ok) {
      setReason("");
      setPassword("");
    }
  };

  const s = state.data;
  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Kill switch"
        title="Kill switch"
        sub="Global and per-category flags, checked before every send batch. Stops in under a minute with no deploy."
      />
      <LoadState of={state} what="the kill switch" />
      <Panel label="All push sending" tone="hi" right={s ? <Badge tone={s.global_enabled ? "ok" : "bad"}>{s.global_enabled ? "Sending" : "Stopped"}</Badge> : null}>
        <p className="text-slate-600">Flips the global flag and marks running campaigns paused.</p>
        {!s ? null : s.global_enabled ? (
          <Button variant="contained" color="error" sx={{ alignSelf: "flex-start" }} disabled={!ready} onClick={() => void flip("global", false)}>
            Stop all sending
          </Button>
        ) : (
          <Button variant="outlined" sx={{ alignSelf: "flex-start" }} disabled={!ready} onClick={() => void flip("global", true)}>
            Resume sending
          </Button>
        )}
        <p className="text-sm text-slate-500">{KILL_NOTE}</p>
      </Panel>
      <Panel label="By category">
        {/* SX-84: "Sends today" sits on its own labelled line under the category, apart from the toggle. */}
        <Table head={["Category", "Sending"]}>
          {(s?.categories ?? []).map((c) => (
            <tr key={c.category}>
              <td>
                <div className="font-bold">{CATEGORY_LABEL[c.category]}</div>
                <div className="text-sm text-slate-500">
                  Sends today: <b className="text-slate-700">{c.sends_today.toLocaleString()}</b>
                </div>
              </td>
              <td>
                <Toggle label={c.enabled ? "On" : "Stopped"} checked={c.enabled} disabled={!ready}
                  onChange={(on) => void flip(c.category, on)} />
              </td>
            </tr>
          ))}
        </Table>
      </Panel>
      <div className="flex flex-wrap gap-3">
        <TextField size="small" label="Reason" multiline minRows={2} sx={{ flex: "1 1 320px" }} value={reason}
          onChange={(e) => setReason(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />
        <TextField size="small" type="password" label="Confirm with your password" sx={{ flex: "1 1 320px" }} value={password}
          autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
      </div>
      <p className="text-sm text-slate-500">
        Each flip is written to the audit log and emailed to the Live Ops manager. No team-channel post at launch.
        {allowed ? "" : " Only an Admin can flip these flags."}
      </p>
    </NotifPage>
  );
};

export default NotifKillSwitch;
