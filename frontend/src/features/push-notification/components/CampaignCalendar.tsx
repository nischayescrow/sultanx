import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import Button from "@mui/material/Button";
import toast from "react-hot-toast";
import {
  fetchCalendar,
  fetchGuardrails,
  rescheduleCampaign,
} from "../services/push-notification.service";
import { apiError, statusLabel, type PushCampaign } from "../push-notification.type";
import { canPush } from "../push-access";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const zoneKey = (value: string | Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));

const zoneClock = (value: string, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(value));
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { hour: read("hour") % 24, minute: read("minute") };
};

const atZone = (
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
) => {
  const guess = Date.UTC(year, month, day, hour, minute, 0);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(guess));
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour") % 24,
    read("minute"),
    read("second"),
  );
  const offset = Math.round((asUtc - guess) / 60000);
  return new Date(guess - offset * 60000);
};

const CampaignCalendar = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canMove = canPush(role, "reschedule");
  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [zone, setZone] = useState("Asia/Riyadh");
  const [ramadanStart, setRamadanStart] = useState<string | null>(null);
  const [ramadanEnd, setRamadanEnd] = useState<string | null>(null);
  const [dropNight, setDropNight] = useState<string | null>(null);
  const [seasonEnd, setSeasonEnd] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<PushCampaign[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = (year: number, month: number, timeZone: string) => {
    const from = atZone(year, month, 1, 0, 0, timeZone);
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const to = atZone(year, month, last, 23, 59, timeZone);
    from.setTime(from.getTime() - 24 * 60 * 60 * 1000);
    to.setTime(to.getTime() + 24 * 60 * 60 * 1000);
    return fetchCalendar(from.toISOString(), to.toISOString())
      .then((res) => setCampaigns(res.data.data ?? []))
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
  };

  useEffect(() => {
    fetchGuardrails()
      .then((res) => {
        const data = res.data.data;
        if (!data) return;
        setZone(data.fallbackTimezone || "Asia/Riyadh");
        setRamadanStart(data.ramadanStart ?? null);
        setRamadanEnd(data.ramadanEnd ?? null);
        setDropNight(data.dropNight ?? null);
        setSeasonEnd(data.seasonEnd ?? null);
      })
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
  }, []);

  useEffect(() => {
    load(cursor.year, cursor.month, zone);
  }, [cursor, zone]);

  const cells = useMemo(() => {
    const noon = new Date(Date.UTC(cursor.year, cursor.month, 1, 12));
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "short",
    }).format(noon);
    const lead = Math.max(0, WEEKDAYS.indexOf(weekday));
    const days = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();
    const blanks = Array.from({ length: lead }, () => null);
    const numbered = Array.from({ length: days }, (_, index) => index + 1);
    return [...blanks, ...numbered];
  }, [cursor, zone]);

  const byDay = useMemo(() => {
    const map = new Map<string, PushCampaign[]>();
    for (const campaign of campaigns) {
      if (!campaign.scheduledAt) continue;
      const key = zoneKey(campaign.scheduledAt, zone);
      const bucket = map.get(key) ?? [];
      bucket.push(campaign);
      map.set(key, bucket);
    }
    return map;
  }, [campaigns, zone]);

  const dayKey = (day: number) =>
    zoneKey(new Date(Date.UTC(cursor.year, cursor.month, day, 12)), zone);

  const shaded = (key: string) => {
    if (!ramadanStart || !ramadanEnd) return false;
    const start = zoneKey(ramadanStart, zone);
    const end = zoneKey(ramadanEnd, zone);
    return key >= start && key <= end;
  };

  const move = async (id: string, day: number) => {
    if (!canMove) return;
    const campaign = campaigns.find((row) => row.id === id);
    if (!campaign?.scheduledAt) return;
    if (campaign.status !== 1 && campaign.status !== 6) return;
    const clock = zoneClock(campaign.scheduledAt, zone);
    const when = atZone(cursor.year, cursor.month, day, clock.hour, clock.minute, zone);
    setBusy(true);
    try {
      const res = await rescheduleCampaign(id, when.toISOString());
      toast.success(res.data.message);
      if (res.data.warning) toast(res.data.warning, { duration: 8000 });
      await load(cursor.year, cursor.month, zone);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
      setDragId(null);
    }
  };

  const title = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(cursor.year, cursor.month, 1, 12)));

  const shift = (delta: number) => {
    const next = new Date(Date.UTC(cursor.year, cursor.month + delta, 1));
    setCursor({ year: next.getUTCFullYear(), month: next.getUTCMonth() });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outlined" onClick={() => shift(-1)}>
          Previous
        </Button>
        <p className="font-semibold">{title}</p>
        <Button variant="outlined" onClick={() => shift(1)}>
          Next
        </Button>
        <span className="text-sm text-slate-500">Times shown in {zone}</span>
      </div>
      <p className="text-sm text-slate-600">
        Drag a scheduled or in-review campaign to another day. The clock time
        stays, and the campaign goes back through review. A sending campaign
        stays where it is. Ramadan dates are shaded when they are saved.
      </p>
      <div className="grid grid-cols-7 gap-2">
        {WEEKDAYS.map((day) => (
          <div key={day} className="text-xs font-semibold text-slate-500 px-1">
            {day}
          </div>
        ))}
        {cells.map((day, index) => {
          if (!day) return <div key={`blank-${index}`} className="min-h-28" />;
          const key = dayKey(day);
          const rows = byDay.get(key) ?? [];
          return (
            <div
              key={key}
              className={`min-h-28 rounded-md border p-1 flex flex-col gap-1 ${
                shaded(key) ? "bg-amber-50 border-amber-200" : "border-slate-200"
              }`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const id = event.dataTransfer.getData("text/plain") || dragId;
                if (id) move(id, day);
              }}
            >
              <div className="text-xs font-semibold flex flex-wrap gap-1">
                <span>{day}</span>
                {dropNight && zoneKey(dropNight, zone) === key && (
                  <span className="text-amber-800">Drop night</span>
                )}
                {seasonEnd && zoneKey(seasonEnd, zone) === key && (
                  <span className="text-sky-800">Season end</span>
                )}
              </div>
              {rows.map((campaign) => {
                const movable = campaign.status === 1 || campaign.status === 6;
                return (
                  <button
                    key={campaign.id}
                    type="button"
                    draggable={movable && !busy}
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/plain", campaign.id);
                      setDragId(campaign.id);
                    }}
                    className={`text-left text-xs rounded px-1 py-0.5 ${
                      movable ? "bg-slate-100 cursor-grab" : "bg-emerald-50"
                    }`}
                    title={campaign.titleEn}
                  >
                    {statusLabel(campaign.status)} · {campaign.titleEn}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CampaignCalendar;
