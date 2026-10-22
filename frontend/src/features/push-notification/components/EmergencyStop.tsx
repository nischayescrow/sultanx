import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { fetchGuardrails, setKillSwitch } from "../services/push-notification.service";
import { apiError } from "../push-notification.type";
import { canPush } from "../push-access";

const EmergencyStop = () => {
  const [enabled, setEnabled] = useState(true);
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const role = useSelector((state: RootState) => state.user.data?.role);
  const allowed = canPush(role, "emergency");

  const load = async () => {
    const res = await fetchGuardrails();
    setEnabled(res.data.data?.enabled !== false);
    setLoaded(true);
  };

  useEffect(() => {
    load().catch((error) => {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    });
  }, []);

  const onSet = async (next: boolean) => {
    if (!reason.trim() || !password) return;
    setBusy(true);
    try {
      const res = await setKillSwitch({ enabled: next, reason: reason.trim(), password });
      toast.success(res.data.message);
      setEnabled(res.data.data?.enabled !== false);
      setReason("");
      setPassword("");
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 max-w-xl">
      <p
        className={`rounded-md px-4 py-3 font-semibold ${
          enabled
            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
            : "bg-red-50 text-red-800 border border-red-200"
        }`}
      >
        {loaded
          ? enabled
            ? "Sends are allowed."
            : "All sends are stopped. Scheduled and in-progress campaigns wait until this is turned back on."
          : "Loading…"}
      </p>
      <TextField
        label="Reason"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        multiline
        minRows={2}
        slotProps={{ htmlInput: { maxLength: 280 } }}
      />
      <TextField
        label="Confirm with your password"
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        helperText="Each flip is written to the audit log."
        autoComplete="current-password"
      />
      <div className="flex flex-wrap gap-3">
        <Button
          variant="contained"
          color="error"
          disabled={busy || !reason.trim() || !password || !enabled || !allowed}
          onClick={() => void onSet(false)}
        >
          {busy ? <CircularProgress size={18} color="inherit" /> : "Stop all sends"}
        </Button>
        <Button
          variant="outlined"
          disabled={busy || !reason.trim() || !password || enabled || !allowed}
          onClick={() => void onSet(true)}
        >
          Allow sends
        </Button>
      </div>
    </div>
  );
};

export default EmergencyStop;
