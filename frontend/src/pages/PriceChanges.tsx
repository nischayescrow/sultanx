import { ROLE_LABEL } from "../lib/access/role-labels";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Pagination from "@mui/material/Pagination";
import Paper from "@mui/material/Paper";
import type { RootState } from "../store/store";
import { STAFF_ROLE_KEYS, StaffRole } from "../lib/access/permissions";
import ReasonDialog from "../components/ui/ReasonDialog";
import { apiError } from "../features/push-notification/push-notification.type";
import { httpStatus } from "../features/game-config/datetime";
import { riyadhLabel } from "../features/deals/deals.logic";
import {
  PRICE_CHANGES_PAGE_SIZE,
  approvePriceChange,
  fetchPriceChanges,
  rejectPriceChange,
} from "../features/item-catalog/services/item-catalog.service";
import { CATALOG_REASON_MAX, cap, fmtPrice, type PriceChange } from "../features/item-catalog/item-catalog.type";

/** What the game did with the decision (a race can end in another state than the one asked for). */
const outcomeText = (c: PriceChange) => {
  switch (c.status) {
    case "applied":
      return `${c.code} is now ${fmtPrice(c.to)}`;
    case "approved":
      return c.effectiveAt
        ? `Signed off · applies when the deal ends (${riyadhLabel(c.effectiveAt)})`
        : "Signed off · applies shortly";
    case "superseded":
      return "Not applied: a newer price change replaced this one";
    case "rejected":
      return "Rejected · the price stays as it is";
    default:
      return "Saved";
  }
};

const FILTERS = [
  { id: "waiting,approved", label: "Open" },
  { id: "applied", label: "Applied" },
  { id: "rejected,superseded", label: "Closed" },
  { id: "", label: "All" },
] as const;

const Kv = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex justify-between gap-3 py-1 border-b border-slate-100 text-sm">
    <span className="text-slate-600">{k}</span>
    <b className="text-right">{v}</b>
  </div>
);

const statusLabel = (c: PriceChange) =>
  c.status === "waiting" ? "Waiting" : c.status === "approved" ? "Approved · after the deal" : cap(c.status);

/** ADM-15c · Bilkesh (Live Ops manager, LEAD) signs off every price change on a live item. */
const PriceChanges = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const me = useSelector((state: RootState) => state.user.data?.id);
  // BF61 (Lobby Config #11): only LEAD (Bilkesh) signs off prices.
  const canSign = role === StaffRole.LEAD;
  const [filter, setFilter] = useState<string>("waiting,approved");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<PriceChange[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<"approve" | "reject" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = (await fetchPriceChanges(filter, page)).data;
      const data = res.data;
      setRows(data);
      setTotal(res.total ?? data.length);
      setSelId((id) => (id && data.some((r) => r.id === id) ? id : (data[0]?.id ?? null)));
      setFailed(false);
    } catch (error) {
      setFailed(true);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  }, [filter, page]);
  const pages = Math.max(1, Math.ceil(total / PRICE_CHANGES_PAGE_SIZE));

  useEffect(() => void load(), [load]);

  const sel = rows.find((r) => r.id === selId) ?? null;
  const mine = !!sel && !!me && sel.requestedBy === me;
  const who = (id: string | null, r: number | null) =>
    id ? `${id === me ? "You" : `…${id.slice(-6)}`}${r ? ` · ${STAFF_ROLE_KEYS[r] ?? r}` : ""}` : "—";

  const decide = async (reason: string, password?: string) => {
    if (!sel) return;
    setBusy(true);
    try {
      const res =
        dialog === "approve"
          ? await approvePriceChange(sel.id, password ?? "", reason)
          : await rejectPriceChange(sel.id, reason);
      const c = res.data.data;
      if (c.status === "superseded") toast(outcomeText(c));
      else toast.success(outcomeText(c));
      setDialog(null);
      await load();
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm flex flex-wrap justify-between gap-3" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <div>
          <p className="text-sm text-slate-500">Live ops · Item catalog</p>
          <p className="text-xl font-bold">Price change · sign-off</p>
          <p className="text-sm text-slate-600">
            {ROLE_LABEL.lead} approves every price change on a live item, like deals and Battle Pass prices.
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <Button component={Link} to="/item-catalog" variant="outlined">Back to catalog</Button>
        </div>
      </div>

      {!canSign && <Alert severity="info">Only {ROLE_LABEL.lead} or an Admin signs price changes off. You can follow them here.</Alert>}
      {failed && <Alert severity="warning">The price changes could not be loaded from the game.</Alert>}

      <div className="flex gap-2">
        {FILTERS.map((f) => (
          <Chip
            key={f.id}
            label={f.label}
            color={f.id === filter ? "primary" : "default"}
            variant={f.id === filter ? "filled" : "outlined"}
            onClick={() => {
              setFilter(f.id);
              setPage(1);
            }}
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-4 items-start">
        <Paper className="flex-[2] min-w-[520px] overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left">
              <tr>
                <th className="p-2">Item</th>
                <th className="p-2 text-right">Now</th>
                <th className="p-2 text-right">New</th>
                <th className="p-2">Band</th>
                <th className="p-2">Requested by</th>
                <th className="p-2">Reason</th>
                <th className="p-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className={`border-t cursor-pointer ${c.id === selId ? "bg-sky-50" : ""}`} onClick={() => setSelId(c.id)}>
                  <td className="p-2 font-bold">{c.code} {c.name}</td>
                  <td className="p-2 text-right whitespace-nowrap">{fmtPrice(c.from)}</td>
                  <td className="p-2 text-right whitespace-nowrap">{fmtPrice(c.to)}</td>
                  <td className={`p-2 ${c.inside ? "" : "text-red-700"}`}>{cap(c.band)}</td>
                  <td className="p-2">{who(c.requestedBy, c.requestedRole)}</td>
                  <td className="p-2">{c.reason}</td>
                  <td className="p-2">{statusLabel(c)}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr><td className="p-4 text-slate-500" colSpan={7}>Nothing here.</td></tr>
              )}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="p-2 flex justify-end">
              <Pagination size="small" count={pages} page={Math.min(page, pages)} onChange={(_, p) => setPage(p)} />
            </div>
          )}
        </Paper>

        {sel && (
          <Paper className="p-4 flex-1 min-w-[300px] flex flex-col gap-2 border-2 border-sky-200">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{sel.code} · {sel.name}</p>
            {sel.from.rarity !== sel.to.rarity && <Kv k="Rarity" v={`${cap(sel.from.rarity)} → ${cap(sel.to.rarity)}`} />}
            <Kv
              k="Effective"
              v={
                sel.appliedAt
                  ? riyadhLabel(sel.appliedAt)
                  : sel.status === "approved" && sel.effectiveAt
                    ? `${riyadhLabel(sel.effectiveAt)} (deal ${sel.waitDealId ?? ""} ends)`
                    : sel.status === "waiting"
                      ? "On approval"
                      : "—"
              }
            />
            <Kv k="Owners" v="Keep the item; no refund or charge" />
            <Kv k="Open store screens" v={'Buyers see "Price changed" and confirm (STO-11b)'} />
            <Kv k="Live deal on this item" v="Deal ends first; change waits" />
            {sel.decidedBy && <Kv k="Decided by" v={`${who(sel.decidedBy, null)}${sel.decidedAt ? ` · ${riyadhLabel(sel.decidedAt)}` : ""}`} />}
            {sel.decisionReason && <Kv k="Decision note" v={sel.decisionReason} />}
            {mine && sel.status === "waiting" && (
              <Alert severity="info">You asked for this change: another person signs it off.</Alert>
            )}
            {canSign && (sel.status === "waiting" || sel.status === "approved") && (
              <div className="flex gap-2 justify-end">
                <Button disabled={busy} onClick={() => setDialog("reject")}>Reject</Button>
                {sel.status === "waiting" && (
                  <Button variant="contained" disabled={busy || mine || !sel.inside} onClick={() => setDialog("approve")}>
                    Approve · password
                  </Button>
                )}
              </div>
            )}
            <p className="text-sm text-slate-500">Approve re-asks the password (Admin sign-in rule). Logged in ADM-39.</p>
          </Paper>
        )}
      </div>

      <ReasonDialog
        reasonRequired={dialog === "reject"}
        open={dialog !== null}
        busy={busy}
        askPassword={dialog === "approve"}
        title={dialog === "approve" ? `Approve ${sel?.code} at ${sel ? fmtPrice(sel.to) : ""}` : `Reject ${sel?.code} price change`}
        confirmLabel={dialog === "approve" ? "Approve" : "Reject"}
        maxReason={CATALOG_REASON_MAX}
        onClose={() => setDialog(null)}
        onConfirm={(reason, extras) => void decide(reason, extras.password)}
      >
        <p className="text-sm">
          {dialog === "approve"
            ? "Owners keep the item; no refund or charge. A live deal on the item ends first."
            : "The price stays as it is."}
        </p>
      </ReasonDialog>
    </div>
  );
};

export default PriceChanges;
