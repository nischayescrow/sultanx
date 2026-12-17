import { useCallback, useEffect, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { LuRefreshCcw } from "react-icons/lu";
import {
  BATCH_TYPES,
  BATCH_TYPE_LABEL,
  BatchFormSchema,
  PLATE_COUNTRIES,
  parsePlateLines,
  startsAtInstant,
  toBatchPayload,
  typeLabel,
  type BatchForm,
} from "../features/plate-auction/schemas/plate-auction.schema";
import {
  cancelAuction,
  closeAuction,
  fetchAuctionRules,
  fetchAuctions,
  fetchTwoDigitWeek,
  scheduleCrownBatch,
  type AuctionRules,
  type AuctionStatus,
  type BatchType,
  type PlateAuctionRow,
  type TwoDigitWeek,
} from "../features/plate-auction/services/plate-auction.service";
import RingLoader from "../components/common/loader/RingLoader";
import { fmtRiyadh } from "../features/game-config/datetime";

/** The board's Duration choices, kept inside the configured Crown length (24–72 h, #14). */
const DURATIONS = [24, 48, 72];
const HOUR = 3_600_000;

const STATUS: Record<AuctionStatus, { label: string; color: "default" | "info" | "success" | "warning" }> = {
  scheduled: { label: "Scheduled", color: "info" },
  live: { label: "Live", color: "success" },
  closed: { label: "Closed", color: "default" },
  cancelled: { label: "Cancelled", color: "warning" },
};

const CLOSE_REASON: Record<string, string> = {
  reserve_met: "Sold to the top bid",
  reserve_not_met: "No bids · back to the Crown pool",
  cancelled: "Cancelled · bids refunded",
};

const rg = (n: number) => `${n.toLocaleString("en-US")} RG`;
/** BF68 item 11: every time on this page is shown on the Riyadh clock, labelled "Riyadh". */
const when = (d: string | Date | null | undefined) => {
  const t = d ? new Date(d) : null;
  return t && !Number.isNaN(t.getTime()) ? fmtRiyadh(t.toISOString()) : "—";
};
const errorText = (e: unknown) => {
  const err = e as { response?: { data?: { message?: string | string[] } }; message?: string };
  const m = err.response?.data?.message ?? err.message ?? "Something went wrong";
  return Array.isArray(m) ? m.join(", ") : m;
};

const Kv = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-4 text-sm border-t border-slate-100 py-1.5">
    <span className="text-slate-600">{k}</span>
    <b className="text-right">{v}</b>
  </div>
);

const DEFAULTS: BatchForm = { batchType: "headline", country: "UAE", startsAt: "", durationHours: 72, platesText: "" };

/**
 * ADM-14 Plate auctions (Live ops · Number Plate Economy, M20). Crown plates
 * only, bid in RG and owned for good by the winner, never re-auctioned
 * (#11–#17). Live ops releases them in batches: Headline / 1-digit on the
 * Crown rules, or a 2-digit batch on the #31 rules (Ashish Q24–28). DriftGame
 * holds the auctions, the escrow and the grant; this page lists them,
 * schedules a batch and closes early or cancels.
 */
const PlateAuction = () => {
  const [rows, setRows] = useState<PlateAuctionRow[]>([]);
  const [rules, setRules] = useState<AuctionRules | null>(null);
  const [week, setWeek] = useState<TwoDigitWeek | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"close" | "cancel" | null>(null);
  const [busy, setBusy] = useState(false);

  const form = useForm<BatchForm>({ resolver: zodResolver(BatchFormSchema), defaultValues: DEFAULTS });
  const [batchType, country, startsAt, durationHours, platesText] = useWatch({
    control: form.control,
    name: ["batchType", "country", "startsAt", "durationHours", "platesText"],
  });
  const plates = useMemo(() => parsePlateLines(platesText ?? "").filter((p) => !p.error), [platesText]);
  const opensIso = startsAtInstant(startsAt ?? "");

  const loadWeek = useCallback(async (c: string, at: string) => {
    try {
      setWeek((await fetchTwoDigitWeek(c, at || undefined)).data.data);
    } catch {
      setWeek(null);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, cfg] = await Promise.all([fetchAuctions(), fetchAuctionRules()]);
      setRows(list.data.data);
      setRules(cfg.data.data);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The Batch summary's "2-digit this week" follows the batch's country and Opens week.
  useEffect(() => {
    if (country) void loadWeek(country, opensIso);
  }, [country, opensIso, loadWeek]);

  const durations = useMemo(
    () => DURATIONS.filter((h) => !rules || (h >= rules.crown.min_hours && h <= rules.crown.max_hours)),
    [rules],
  );
  const hours = batchType === "two_digit" ? (rules?.two_digit.hours ?? 24) : durationHours;
  const opensAt = opensIso ? new Date(opensIso) : null;
  const closesAt = opensAt ? new Date(opensAt.getTime() + hours * HOUR) : null;

  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const open = selected && (selected.status === "scheduled" || selected.status === "live");

  const onSchedule = form.handleSubmit(async (data) => {
    setBusy(true);
    try {
      const res = await scheduleCrownBatch(toBatchPayload(data));
      toast.success(res.data.message);
      form.reset({ ...data, platesText: "" });
      await Promise.all([load(), loadWeek(data.country, opensIso)]);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  });

  const onConfirm = async () => {
    if (!selected || !confirm) return;
    setBusy(true);
    try {
      const res = confirm === "close" ? await closeAuction(selected.id) : await cancelAuction(selected.id);
      toast.success(res.data.message);
      setConfirm(null);
      await Promise.all([load(), loadWeek(country, opensIso)]);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const inBatch = batchType === "two_digit" ? plates.length : 0;

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-sm text-slate-500">Live ops · Number Plate Economy</p>
          <p className="text-xl font-bold">Plate auctions</p>
          <p className="text-sm text-slate-600">
            Crown plates only, bid in RG, owned for good by the winner and never re-auctioned. Live-ops releases them in
            batches (Number Plate Economy #10–19, #31).
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <Button variant="outlined" startIcon={<LuRefreshCcw />} onClick={() => void load()} disabled={loading}>
            Refresh
          </Button>
        </div>
      </div>

      <Paper className="p-4 overflow-x-auto">
        <table className="w-full text-sm" aria-label="Plate auctions">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Plate</th>
              <th className="py-1 pr-4">Country</th>
              <th className="py-1 pr-4">Type</th>
              <th className="py-1 pr-4">Opens</th>
              <th className="py-1 pr-4">Closes</th>
              <th className="py-1 pr-4 text-right">Top bid</th>
              <th className="py-1 pr-4 text-right">Bids</th>
              <th className="py-1">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr
                key={a.id}
                onClick={() => setSelectedId(a.id === selectedId ? null : a.id)}
                className={`border-t border-slate-100 align-middle cursor-pointer ${
                  a.id === selectedId ? "bg-amber-50" : "hover:bg-slate-50"
                }`}
              >
                <td className="py-2 pr-4 font-bold whitespace-nowrap" style={{ fontSize: 32 }}>
                  {a.display || "—"}
                </td>
                <td className="py-2 pr-4">{a.country || "—"}</td>
                <td className="py-2 pr-4">
                  {/* Rows from before M20 (seasonal lease auctions) carry no plate ID. */}
                  {!a.plateKey ? <Chip size="small" variant="outlined" label="Pre-M20 lease auction" /> : typeLabel(a)}
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">{when(a.startsAt)}</td>
                <td className="py-2 pr-4 whitespace-nowrap">{when(a.endsAt)}</td>
                <td className="py-2 pr-4 text-right whitespace-nowrap">
                  {a.bidCount ? rg(a.finalPrice ?? a.currentHighestBid) : "—"}
                </td>
                <td className="py-2 pr-4 text-right">{a.bidCount}</td>
                <td className="py-2">
                  <Chip size="small" label={STATUS[a.status].label} color={STATUS[a.status].color} />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-3 text-slate-500">
                  {loading ? <RingLoader size="sm" /> : "No plate auctions yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Paper>

      <div className="flex flex-wrap gap-4 items-start">
        <Paper className="p-4 flex-[2] min-w-96 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <p className="font-semibold">Schedule a batch</p>
            <span className="flex-1" />
            <Chip size="small" color="warning" label="Crown" />
          </div>

          <div className="flex flex-wrap gap-4 items-end">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">Batch type</span>
              <Controller
                control={form.control}
                name="batchType"
                render={({ field }) => (
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    aria-label="Batch type"
                    value={field.value}
                    onChange={(_, v: BatchType | null) => v && field.onChange(v)}
                  >
                    {BATCH_TYPES.map((t) => (
                      <ToggleButton key={t} value={t}>
                        {BATCH_TYPE_LABEL[t]}
                      </ToggleButton>
                    ))}
                  </ToggleButtonGroup>
                )}
              />
            </div>
            <Controller
              control={form.control}
              name="country"
              render={({ field }) => (
                <TextField select size="small" label="Country" sx={{ width: 120 }} {...field}>
                  {PLATE_COUNTRIES.map((c) => (
                    <MenuItem key={c} value={c}>
                      {c}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <Controller
              control={form.control}
              name="startsAt"
              render={({ field, fieldState }) => (
                <TextField
                  type="datetime-local"
                  size="small"
                  label="Opens (Riyadh)"
                  sx={{ width: 240 }}
                  slotProps={{ inputLabel: { shrink: true } }}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message ?? "Empty = opens now"}
                  {...field}
                />
              )}
            />
            <div className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">Duration</span>
              {batchType === "two_digit" ? (
                <ToggleButtonGroup exclusive size="small" aria-label="Duration" value={hours}>
                  <ToggleButton value={hours} disabled>
                    {hours} h (fixed)
                  </ToggleButton>
                </ToggleButtonGroup>
              ) : (
                <Controller
                  control={form.control}
                  name="durationHours"
                  render={({ field }) => (
                    <ToggleButtonGroup
                      exclusive
                      size="small"
                      aria-label="Duration"
                      value={field.value}
                      onChange={(_, v: number | null) => v && field.onChange(v)}
                    >
                      {durations.map((h) => (
                        <ToggleButton key={h} value={h}>
                          {h} h
                        </ToggleButton>
                      ))}
                    </ToggleButtonGroup>
                  )}
                />
              )}
            </div>
          </div>

          <Controller
            control={form.control}
            name="platesText"
            render={({ field, fieldState }) => (
              <TextField
                multiline
                minRows={4}
                label="Plates in this batch (one per line; only Crown-list plates are accepted)"
                placeholder={"A 7\nA 1111\nA 786\nKING"}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
                slotProps={{ inputLabel: { shrink: true } }}
                {...field}
              />
            )}
          />

          {rules && (
            <div>
              <Kv
                k="Headline / 1-digit"
                v={`${rg(rules.crown.min_bid)} start · +${rg(rules.crown.step)} · ${rules.crown.min_hours}–${rules.crown.max_hours} h`}
              />
              <Kv
                k="2-digit batch (#31)"
                v={`Up to ${rules.two_digit.batch_size} per country per week · ${rg(rules.two_digit.reserve)} start · +${rg(
                  rules.two_digit.step,
                )} · fixed ${rules.two_digit.hours} h · code A 2-digit uses headline rules`}
              />
              <Kv
                k="Max bid · anti-snipe · VIP window"
                v={`Max bid held in escrow · +${Math.round(rules.crown.anti_snipe_seconds / 60)} min on late bids · VIP ${
                  rules.crown.vip_window_hours
                } h early`}
              />
              <Kv k="Ownership" v="Permanent · never re-auctioned" />
              <Kv k="No bids" v="Plate returns to the Crown pool for a later batch" />
            </div>
          )}
        </Paper>

        <div className="flex-1 min-w-80 flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-2" sx={{ border: "1px solid", borderColor: "warning.light" }}>
            <p className="font-semibold">Batch summary</p>
            <Kv k="Plates" v={String(plates.length)} />
            <Kv k="Opens / closes" v={`${opensAt ? when(opensAt) : "Now"} · ${closesAt ? when(closesAt) : `+${hours} h`}`} />
            <Kv
              k={`2-digit this week · ${country}`}
              v={
                week
                  ? `${week.count + inBatch} / ${week.cap}${inBatch ? ` (${inBatch} in this batch)` : ""}`
                  : "—"
              }
            />
            <p className="text-sm text-slate-500">
              A Captain can lead at most {week?.leadCap ?? rules?.two_digit.lead_cap ?? 3} two-digit auctions at once
              (server rule).
            </p>
            <Button variant="contained" onClick={() => void onSchedule()} disabled={busy || !rules}>
              Schedule batch
            </Button>
          </Paper>

          {selected && (
            <Paper className="p-4 flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <p className="font-semibold">Auction · {selected.display || "pre-M20"}</p>
                <span className="flex-1" />
                <Chip size="small" label={STATUS[selected.status].label} color={STATUS[selected.status].color} />
              </div>
              <Kv
                k="Rules"
                v={!selected.plateKey ? "Pre-M20 lease" : selected.kind === "two_digit" ? "2-digit batch" : "Crown"}
              />
              <Kv k="Minimum bid" v={`${rg(selected.minBid)} · +${rg(selected.bidIncrement)} steps`} />
              <Kv k="VIP window until" v={when(selected.vipUntil)} />
              <Kv k="Reserve met" v={selected.reserveMet ? "Yes" : "No"} />
              {selected.leaderName !== null && <Kv k="Leading" v={selected.leaderName || "—"} />}
              {selected.winnerName !== null && <Kv k="Winner" v={selected.winnerName || "—"} />}
              {selected.finalPrice !== null && <Kv k="Final price" v={rg(selected.finalPrice)} />}
              {selected.closeReason && <Kv k="Result" v={CLOSE_REASON[selected.closeReason] ?? selected.closeReason} />}
              {selected.batchId && <Kv k="Batch" v={selected.batchId} />}
              {open && (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {/* The game closes live auctions only ("Only live auctions can be closed!"). */}
                  {selected.status === "live" && (
                    <Button variant="outlined" onClick={() => setConfirm("close")} disabled={busy}>
                      Close early
                    </Button>
                  )}
                  <Button variant="outlined" color="error" onClick={() => setConfirm("cancel")} disabled={busy}>
                    Cancel auction
                  </Button>
                  {selected.status === "scheduled" && (
                    <span className="text-sm text-slate-500">Not open yet: it can be cancelled, not closed early.</span>
                  )}
                </div>
              )}
            </Paper>
          )}
        </div>
      </div>

      <Dialog open={!!confirm} onClose={() => setConfirm(null)}>
        <DialogTitle>{confirm === "close" ? "Close early?" : "Cancel auction?"}</DialogTitle>
        <DialogContent>
          <p className="text-sm">
            {confirm === "close"
              ? `${selected?.display}: the top bidder wins the plate now and every other bid is refunded in full. With no bids, the plate goes back to the Crown pool.`
              : `${selected?.display}: every bid is refunded in full and the plate goes back to the Crown pool.`}
          </p>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>Back</Button>
          <Button
            variant="contained"
            color={confirm === "cancel" ? "error" : "primary"}
            onClick={() => void onConfirm()}
            disabled={busy}
          >
            {confirm === "close" ? "Close early" : "Cancel auction"}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
};

export default PlateAuction;
