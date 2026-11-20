import { useCallback, useEffect, useMemo, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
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
import { FiPlus, FiX } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import {
  CrownBatchFormSchema,
  PLATE_COUNTRIES,
  crownKindLabel,
  emptyPlateLine,
  isTwoDigitBatch,
  toBatchPayload,
  type CrownBatchForm,
} from "../features/plate-auction/schemas/plate-auction.schema";
import {
  cancelAuction,
  closeAuction,
  fetchAuctionRules,
  fetchAuctions,
  scheduleCrownBatch,
  type AuctionRules,
  type AuctionStatus,
  type PlateAuctionRow,
} from "../features/plate-auction/services/plate-auction.service";

/** The board's Duration choices, kept inside the configured Crown length (24–72 h, #14). */
const DURATIONS = [24, 48, 72];

const STATUS: Record<AuctionStatus, { label: string; color: "default" | "info" | "success" | "warning" }> = {
  scheduled: { label: "Scheduled", color: "info" },
  live: { label: "Live", color: "success" },
  closed: { label: "Closed", color: "default" },
  cancelled: { label: "Cancelled", color: "warning" },
};

const CLOSE_REASON: Record<string, string> = {
  reserve_met: "Sold to the top bid",
  reserve_not_met: "No bids · back to the Crown list",
  cancelled: "Cancelled · bids refunded",
};

const rg = (n: number) => `${n.toLocaleString("en-US")} RG`;
const when = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";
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

/**
 * ADM-14 Plate auctions (Live ops · Number Plate Economy, M20). Crown plates
 * are 1-of-1, bid in RG and owned for good by the winner (#12–#17); 2-digit
 * plates without code A run as weekly batches on their own rules (#31).
 * DriftGame holds the auctions, the escrow and the grant; this page lists
 * them, schedules a Crown batch and closes early or cancels.
 */
const PlateAuction = () => {
  const [rows, setRows] = useState<PlateAuctionRow[]>([]);
  const [rules, setRules] = useState<AuctionRules | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"close" | "cancel" | null>(null);
  const [busy, setBusy] = useState(false);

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

  const form = useForm<CrownBatchForm>({
    resolver: zodResolver(CrownBatchFormSchema),
    defaultValues: { plates: [emptyPlateLine()], startsAt: "", durationHours: 72 },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "plates" });
  const lines = useWatch({ control: form.control, name: "plates" }) ?? [];
  const twoDigit = lines.filter((p) => isTwoDigitBatch(p.code ?? "", p.number ?? "")).length;
  const crown = lines.filter((p) => p.number && !isTwoDigitBatch(p.code ?? "", p.number)).length;

  const durations = useMemo(
    () => DURATIONS.filter((h) => !rules || (h >= rules.crown.min_hours && h <= rules.crown.max_hours)),
    [rules],
  );

  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const open = selected && (selected.status === "scheduled" || selected.status === "live");

  const onSchedule = form.handleSubmit(async (data) => {
    setBusy(true);
    try {
      const res = await scheduleCrownBatch(toBatchPayload(data));
      toast.success(res.data.message);
      form.reset({ plates: [emptyPlateLine()], startsAt: "", durationHours: data.durationHours });
      await load();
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
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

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
            1-of-1 Crown plates, bid in RG. The winner owns the plate for good. Live ops schedules each auction.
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
              <th className="py-1 pr-4">Category</th>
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
                <td className="py-2 pr-4">
                  {/* Rows from before M20 (seasonal lease auctions) carry no plate ID. */}
                  {!a.plateKey ? (
                    <Chip size="small" variant="outlined" label="Pre-M20 lease auction" />
                  ) : (
                    crownKindLabel(a.crownKind, a.code)
                  )}
                  {a.kind === "two_digit" && <Chip size="small" label="2-digit batch" sx={{ ml: 1 }} />}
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
                <td colSpan={7} className="py-3 text-slate-500">
                  {loading ? "Loading…" : "No plate auctions yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Paper>

      <div className="flex flex-wrap gap-4 items-start">
        <Paper className="p-4 flex-[2] min-w-96 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <p className="font-semibold">Schedule · Crown batch</p>
            <span className="flex-1" />
            <Chip size="small" color="warning" label={`${lines.length} plate${lines.length === 1 ? "" : "s"}`} />
          </div>

          {fields.map((f, i) => (
            <div key={f.id} className="flex flex-wrap gap-2 items-start">
              <Controller
                control={form.control}
                name={`plates.${i}.country`}
                render={({ field }) => (
                  <TextField select size="small" label="Country" sx={{ width: 110 }} {...field}>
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
                name={`plates.${i}.code`}
                render={({ field, fieldState }) => (
                  <TextField
                    size="small"
                    label="Code"
                    sx={{ width: 90 }}
                    slotProps={{ htmlInput: { maxLength: 1 } }}
                    error={!!fieldState.error}
                    helperText={fieldState.error?.message}
                    {...field}
                  />
                )}
              />
              <Controller
                control={form.control}
                name={`plates.${i}.number`}
                render={({ field, fieldState }) => (
                  <TextField
                    size="small"
                    label="Number or name"
                    sx={{ width: 200 }}
                    error={!!fieldState.error}
                    helperText={fieldState.error?.message}
                    {...field}
                  />
                )}
              />
              <span className="text-sm text-slate-500 pt-2 min-w-32">
                {lines[i]?.number
                  ? isTwoDigitBatch(lines[i].code ?? "", lines[i].number)
                    ? "2-digit batch rules"
                    : "Crown rules"
                  : ""}
              </span>
              {fields.length > 1 && (
                <Button size="small" color="inherit" onClick={() => remove(i)} aria-label="Remove plate">
                  <FiX />
                </Button>
              )}
            </div>
          ))}
          <div>
            <Button size="small" startIcon={<FiPlus />} onClick={() => append(emptyPlateLine())} disabled={fields.length >= 50}>
              Add plate
            </Button>
          </div>

          <div className="flex flex-wrap gap-4 items-end">
            <Controller
              control={form.control}
              name="startsAt"
              render={({ field, fieldState }) => (
                <TextField
                  type="datetime-local"
                  size="small"
                  label="Opens"
                  sx={{ width: 240 }}
                  slotProps={{ inputLabel: { shrink: true } }}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message ?? "Empty = opens now"}
                  {...field}
                />
              )}
            />
            <div className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">Duration (Crown)</span>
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
            </div>
          </div>

          {rules && (
            <div>
              <Kv k="Reserve and minimum bid" v={`${rg(rules.crown.min_bid)} · +${rg(rules.crown.step)} steps`} />
              <Kv
                k="Anti-snipe"
                v={`+${Math.round(rules.crown.anti_snipe_seconds / 60)} min on late bids`}
              />
              <Kv k="Sultan's VIP Circle window" v={`${rules.crown.vip_window_hours} h early bidding`} />
              <Kv k="Ownership" v="The winner owns the plate for good" />
              <Kv k="Escrow" v="Bids held; losing bids refunded in full at close" />
            </div>
          )}
        </Paper>

        <div className="flex-1 min-w-80 flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-2" sx={{ border: "1px solid", borderColor: "warning.light" }}>
            <p className="font-semibold">2-digit batch</p>
            {rules && (
              <>
                <p className="text-sm text-slate-600">
                  2-digit plates (10–99, not code A) run on their own rules, at most {rules.two_digit.batch_size} per
                  country a week.
                </p>
                <Kv k="Reserve" v={`${rg(rules.two_digit.reserve)} · +${rg(rules.two_digit.step)} steps`} />
                <Kv k="Length" v={`${rules.two_digit.hours} h (fixed)`} />
                <Kv k="Leading at once" v={`At most ${rules.two_digit.lead_cap} per Captain`} />
              </>
            )}
            <Kv k="In this batch" v={`${crown} Crown · ${twoDigit} 2-digit`} />
            <Button variant="contained" onClick={() => void onSchedule()} disabled={busy || !rules}>
              Schedule auction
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
              ? `${selected?.display}: the top bidder wins the plate now and every other bid is refunded in full. With no bids, the plate goes back to the Crown list.`
              : `${selected?.display}: every bid is refunded in full and the plate goes back to the Crown list.`}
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
