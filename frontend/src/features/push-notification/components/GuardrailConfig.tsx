import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { fetchGuardrails, updateGuardrails } from "../services/push-notification.service";
import { apiError } from "../push-notification.type";
import { canPush } from "../push-access";

const CATEGORIES = [
  "Economy",
  "Progression",
  "LiveOps",
  "Social",
  "Monetization",
] as const;

type Flags = Record<(typeof CATEGORIES)[number], boolean>;

const defaultFlags = (): Flags => ({
  Economy: true,
  Progression: true,
  LiveOps: true,
  Social: true,
  Monetization: true,
});

const dateInput = (value?: string | null) => (value ? String(value).slice(0, 10) : "");

const GuardrailConfig = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canEdit = canPush(role, "guardrailWrite");
  const [categories, setCategories] = useState<Flags>(defaultFlags);
  const [dailyCap, setDailyCap] = useState("2");
  const [weeklyCap, setWeeklyCap] = useState("6");
  const [quietStart, setQuietStart] = useState("23:00");
  const [quietEnd, setQuietEnd] = useState("09:00");
  const [ramadanStart, setRamadanStart] = useState("");
  const [ramadanEnd, setRamadanEnd] = useState("");
  const [ramadanWindowStart, setRamadanWindowStart] = useState("19:30");
  const [ramadanWindowEnd, setRamadanWindowEnd] = useState("23:30");
  const [fallbackTimezone, setFallbackTimezone] = useState("Asia/Riyadh");
  const [dropNight, setDropNight] = useState("");
  const [seasonEnd, setSeasonEnd] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchGuardrails()
      .then((res) => {
        const data = res.data.data;
        if (!data) return;
        setCategories({ ...defaultFlags(), ...data.categories });
        setDailyCap(String(data.dailyCap ?? 2));
        setWeeklyCap(String(data.weeklyCap ?? 6));
        setQuietStart(data.quietStart || "23:00");
        setQuietEnd(data.quietEnd || "09:00");
        setRamadanStart(dateInput(data.ramadanStart));
        setRamadanEnd(dateInput(data.ramadanEnd));
        setRamadanWindowStart(data.ramadanWindowStart || "19:30");
        setRamadanWindowEnd(data.ramadanWindowEnd || "23:30");
        setFallbackTimezone(data.fallbackTimezone || "Asia/Riyadh");
        setDropNight(dateInput(data.dropNight));
        setSeasonEnd(dateInput(data.seasonEnd));
      })
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
  }, []);

  const onSave = async () => {
    if (!reason.trim()) return;
    setBusy(true);
    try {
      const res = await updateGuardrails({
        categories,
        dailyCap: Number(dailyCap),
        weeklyCap: Number(weeklyCap),
        quietStart,
        quietEnd,
        ramadanStart: ramadanStart || null,
        ramadanEnd: ramadanEnd || null,
        ramadanWindowStart,
        ramadanWindowEnd,
        fallbackTimezone: fallbackTimezone.trim() || "Asia/Riyadh",
        dropNight: dropNight || null,
        seasonEnd: seasonEnd || null,
        reason: reason.trim(),
      });
      toast.success(res.data.message);
      setReason("");
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      <p className="text-sm text-slate-600">
        Category switches stop campaigns of that category. System stays on.
        Gameplay and re-engagement have no switch. The worker applies the daily
        cap, the weekly cap, quiet hours, and the Ramadan window. Quiet hours
        use the fallback timezone until a player timezone exists.
      </p>

      <div className="flex flex-col gap-2">
        {CATEGORIES.map((category) => (
          <label key={category} className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={categories[category]}
              onChange={(event) =>
                setCategories((current) => ({
                  ...current,
                  [category]: event.target.checked,
                }))
              }
            />
            {category} {categories[category] ? "on" : "off"}
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <TextField
          label="Daily cap"
          type="number"
          value={dailyCap}
          onChange={(event) => setDailyCap(event.target.value)}
          sx={{ width: 140 }}
          slotProps={{ htmlInput: { min: 0, max: 20 } }}
        />
        <TextField
          label="Weekly cap"
          type="number"
          value={weeklyCap}
          onChange={(event) => setWeeklyCap(event.target.value)}
          sx={{ width: 140 }}
          slotProps={{ htmlInput: { min: 0, max: 50 } }}
        />
        <TextField
          label="Quiet hours start"
          type="time"
          value={quietStart}
          onChange={(event) => setQuietStart(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label="Quiet hours end"
          type="time"
          value={quietEnd}
          onChange={(event) => setQuietEnd(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </div>

      <div className="flex flex-wrap gap-3">
        <TextField
          label="Ramadan start"
          type="date"
          value={ramadanStart}
          onChange={(event) => setRamadanStart(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label="Ramadan end"
          type="date"
          value={ramadanEnd}
          onChange={(event) => setRamadanEnd(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label="Ramadan window start"
          type="time"
          value={ramadanWindowStart}
          onChange={(event) => setRamadanWindowStart(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label="Ramadan window end"
          type="time"
          value={ramadanWindowEnd}
          onChange={(event) => setRamadanWindowEnd(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </div>

      <div className="flex flex-wrap gap-3">
        <TextField
          label="Fallback timezone"
          value={fallbackTimezone}
          onChange={(event) => setFallbackTimezone(event.target.value)}
          helperText="Used when a player has no timezone. Example: Asia/Riyadh"
          sx={{ minWidth: 280 }}
        />
        <TextField
          label="Drop night"
          type="date"
          value={dropNight}
          onChange={(event) => setDropNight(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          label="Season end"
          type="date"
          value={seasonEnd}
          onChange={(event) => setSeasonEnd(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </div>

      <TextField
        label="Reason for this change"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        multiline
        minRows={2}
        slotProps={{ htmlInput: { maxLength: 280 } }}
      />
      <Button
        variant="contained"
        className="self-start"
        disabled={busy || !reason.trim() || !canEdit}
        onClick={() => void onSave()}
      >
        {busy ? <CircularProgress size={18} color="inherit" /> : "Save guardrails"}
      </Button>
    </div>
  );
};

export default GuardrailConfig;
