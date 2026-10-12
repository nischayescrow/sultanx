import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import Button from "@mui/material/Button";
import toast from "react-hot-toast";
import {
  fetchRunning,
  pauseCampaign,
  resumeCampaign,
} from "../services/push-notification.service";
import { apiError, statusLabel, type PushCampaign } from "../push-notification.type";
import { canPush } from "../push-access";

const RunningCampaigns = () => {
  const [rows, setRows] = useState<PushCampaign[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canPause = canPush(role, "pause");

  const load = () =>
    fetchRunning()
      .then((res) => setRows(res.data.data ?? []))
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const act = async (id: string, pause: boolean) => {
    setBusyId(id);
    try {
      const res = pause ? await pauseCampaign(id) : await resumeCampaign(id);
      toast.success(res.data.message);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-600">
        Delivery progress for scheduled and sending campaigns. Opens and
        opt-outs stay empty until the game reports them. This list refreshes
        every few seconds.
      </p>
      {rows.length === 0 && (
        <p className="text-sm text-slate-500">No scheduled or sending campaigns.</p>
      )}
      {rows.map((row) => (
        <div key={row.id} className="rounded-md border border-slate-200 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{row.titleEn}</p>
            <span className="text-xs font-semibold px-2 py-1 rounded-full bg-slate-100">
              {statusLabel(row.status)}
            </span>
            {row.paused && (
              <span className="text-xs font-semibold px-2 py-1 rounded-full bg-amber-100 text-amber-800">
                Paused
              </span>
            )}
            <span className="text-sm text-slate-500">{row.audienceLabel}</span>
          </div>
          <div className="grid grid-cols-3 gap-3 max-w-xl">
            <div>
              <p className="text-xs uppercase text-slate-500">Targeted</p>
              <p className="text-xl font-bold">{row.targetedCount}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-slate-500">Firebase accepted</p>
              <p className="text-xl font-bold">{row.successCount}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-slate-500">Failed</p>
              <p className="text-xl font-bold">{row.failureCount}</p>
            </div>
          </div>
          {row.usedFallbackZone && (
            <p className="text-sm text-slate-600">
              Quiet hours used the fallback timezone. Players do not have a timezone stored.
            </p>
          )}
          {row.errorMessage && <p className="text-sm text-red-700">{row.errorMessage}</p>}
          {(row.failures?.length ?? 0) > 0 && (
            <ul className="text-sm text-slate-600">
              {row.failures!.slice(0, 8).map((failure) => (
                <li key={`${failure.userId}-${failure.reason}`}>
                  {failure.playerId}: {failure.reason}
                </li>
              ))}
            </ul>
          )}
          <div>
            {row.paused ? (
              <Button
                variant="contained"
                disabled={busyId === row.id || !canPause}
                onClick={() => act(row.id, false)}
              >
                Resume
              </Button>
            ) : (
              <Button
                variant="outlined"
                disabled={busyId === row.id || !canPause}
                onClick={() => act(row.id, true)}
              >
                Pause
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

export default RunningCampaigns;
