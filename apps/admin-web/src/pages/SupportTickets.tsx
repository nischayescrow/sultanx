import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams, type SetURLSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import MyDialog from "../components/ui/MyDialog";
import { httpStatus } from "../features/game-config/datetime";
import { ConfirmDialog } from "../features/notif/components/NotifUi";
import {
  apiError,
  formatPushDate,
} from "../features/push-notification/push-notification.type";
import { ageOf } from "../features/report/report.type";
import {
  fetchTicket,
  fetchTicketAttachment,
  fetchTicketRenameCards,
  fetchTickets,
  grantTicketRenameCard,
  replyToTicket,
} from "../features/support/services/support.service";
import {
  CATEGORY_LABELS,
  lengthOf,
  SLA_LABELS,
  STATUS_COLOR,
  STATUS_LABELS,
  type TicketCategory,
  type TicketDetail,
  type TicketKpis,
  type TicketRow,
  type TicketStatus,
} from "../features/support/support.type";
import RingLoader from "../components/common/loader/RingLoader";

/** BF34a #13 · ADM-21b Purchase panel (board ADM-Players-Master; Customer Support rule 8). */
const PURCHASE_COPY = {
  state: "State",
  kind: "Purchase",
  kinds: { rg_pack: "RG pack", subscription: "Subscription" },
  rg: "RG",
  purchased: "Purchased",
  refunded: "Refunded",
  notFound: "No order of this Captain has this ID",
  link: "Store support link",
  linkUnset: "Store support link not set (help_centre.store_support_urls)",
  help: "Triage in-app first; genuine billing disputes get a deep link to Apple or Google support.",
};

const purchaseState = (p: TicketDetail["purchase"]): string =>
  !p || p.lookup === "none" ? "—" : p.lookup === "not_found" ? PURCHASE_COPY.notFound : p.state ?? "—";

const CATEGORY_FILTERS: { value: "" | TicketCategory; label: string }[] = [
  { value: "", label: "All" },
  ...(Object.keys(CATEGORY_LABELS) as TicketCategory[]).map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
];

const STATUS_FILTERS = ["", ...(Object.keys(STATUS_LABELS) as TicketStatus[])];

const playerName = (p: { username: string | null; player_id: string | null }) =>
  p.username ?? p.player_id ?? "Deleted account";

/** Queue view from the URL; anything unknown falls back to the default (all, page 1, 20). */
const queueOf = (params: URLSearchParams) => {
  const category = params.get("category") ?? "";
  const status = params.get("status") ?? "";
  const page = Number(params.get("page"));
  const size = Number(params.get("size"));
  return {
    category: (CATEGORY_FILTERS.some((c) => c.value === category) ? category : "") as "" | TicketCategory,
    status: (STATUS_FILTERS.includes(status) ? status : "") as "" | TicketStatus,
    page: Number.isInteger(page) && page > 1 ? page - 1 : 0,
    pageSize: PaginationOption.includes(size) ? size : 20,
  };
};

/**
 * ADM-21a Support tickets and ADM-21b Ticket (Admin canvas, Players &
 * Moderation; Customer Support R2–R8): first reply within 48 h, 24 h for
 * Sultan's VIP Circle and payment tickets; replies reach the player by Inbox and
 * NT-029. The ticket opens on the same page (`?ticket=<no>`); a ban appeal
 * opens in Ban appeals (ADM-20), and its ticket view here offers no reply.
 */
const SupportTickets = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const ticketNo = params.get("ticket");
  const setTicket = (row: TicketRow | null) => {
    if (row?.source === "appeal") {
      navigate(`/ban-appeals?appeal=${encodeURIComponent(row.ticket_no)}`);
      return;
    }
    const next = new URLSearchParams(params);
    if (row) next.set("ticket", row.ticket_no);
    else next.delete("ticket");
    setParams(next);
  };
  return ticketNo ? (
    <Ticket ticketNo={ticketNo} onBack={() => setTicket(null)} />
  ) : (
    <TicketQueue params={params} setParams={setParams} onOpen={setTicket} />
  );
};

const Kpi = ({ label, value }: { label: string; value: number | undefined }) => (
  <Paper className="p-4 flex flex-col gap-1 flex-1 min-w-[160px]">
    <span className="text-sm text-slate-500">{label}</span>
    <b className="text-2xl">{value ?? "—"}</b>
  </Paper>
);

const TicketQueue = ({ params, setParams, onOpen }: {
  params: URLSearchParams;
  setParams: SetURLSearchParams;
  onOpen: (row: TicketRow) => void;
}) => {
  const [rows, setRows] = useState<TicketRow[]>([]);
  const [total, setTotal] = useState(0);
  const [kpis, setKpis] = useState<TicketKpis | null>(null);
  const { category, status, page, pageSize } = queueOf(params);
  const setQuery = (patch: Partial<Record<"category" | "status" | "page" | "size", string>>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };
  const query = `${category}|${status}|${page}|${pageSize}`;
  const [loadedQuery, setLoadedQuery] = useState("");
  const loading = loadedQuery !== query;

  useEffect(() => {
    let live = true;
    fetchTickets({ category: category || undefined, status: status || undefined, page: page + 1, limit: pageSize })
      .then((res) => {
        if (!live) return;
        setRows(res.data.data ?? []);
        setTotal(res.data.total ?? 0);
        setKpis(res.data.kpis ?? null);
      })
      .catch((error) => live && toast.error(apiError(error)))
      .finally(() => live && setLoadedQuery(query));
    return () => {
      live = false;
    };
  }, [query, category, status, page, pageSize]);

  const columns: GridColDef<TicketRow>[] = [
    {
      field: "ticket_no", headerName: "Ticket", width: 160, sortable: false,
      renderCell: (p) => <Button size="small" onClick={() => onOpen(p.row)}>{p.row.ticket_no}</Button>,
    },
    { field: "category", headerName: "Category", width: 170, valueGetter: (_v, row) => CATEGORY_LABELS[row.category] },
    {
      field: "player", headerName: "Player", flex: 1, minWidth: 200,
      valueGetter: (_v, row) => `${playerName(row.player)} · ${row.player.player_id ?? "—"}`,
    },
    {
      field: "sla", headerName: "SLA", width: 200,
      renderCell: (p) => (
        <span className={p.row.over_sla ? "text-red-700 font-semibold" : ""}>
          {SLA_LABELS[p.row.sla]}{p.row.over_sla ? " · over" : ""}
        </span>
      ),
    },
    { field: "created_at", headerName: "Age", width: 100, valueGetter: (_v, row) => ageOf(row.created_at) },
    {
      field: "status", headerName: "Status", width: 120,
      renderCell: (p) => <Chip size="small" label={STATUS_LABELS[p.row.status]} color={STATUS_COLOR[p.row.status]} />,
    },
  ];

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <p className="text-sm text-slate-500">Players · Customer Support</p>
        <p className="text-xl font-bold">Support tickets</p>
        <p>
          First reply within 48 h; 24 h for Sultan's VIP Circle and payment tickets. Replies reach the player by
          notification and Inbox.
        </p>
      </div>
      <div className="flex flex-wrap gap-4">
        <Kpi label="Open" value={kpis?.open} />
        <Kpi label="Over SLA" value={kpis?.over_sla} />
        <Kpi label="In review" value={kpis?.in_review} />
        <Kpi label="Resolved" value={kpis?.resolved} />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Category">
        {CATEGORY_FILTERS.map((c) => (
          <Chip key={c.label} label={c.label}
            color={category === c.value ? "primary" : "default"}
            variant={category === c.value ? "filled" : "outlined"}
            onClick={() => setQuery({ category: c.value, page: "1" })} />
        ))}
        <TextField select size="small" label="Status" value={status} sx={{ minWidth: 150, ml: "auto" }}
          onChange={(e) => setQuery({ status: e.target.value, page: "1" })}>
          {STATUS_FILTERS.map((s) => (
            <MenuItem key={s || "all"} value={s}>{s ? STATUS_LABELS[s as TicketStatus] : "All"}</MenuItem>
          ))}
        </TextField>
      </div>
      <Paper sx={{ height: 560 }}>
        <DataGrid rows={rows} columns={columns} loading={loading} rowCount={total}
          getRowId={(row) => row.ticket_no}
          paginationMode="server" paginationModel={{ page, pageSize }}
          onPaginationModelChange={(m) => setQuery({ page: String(m.page + 1), size: String(m.pageSize) })}
          pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick />
      </Paper>
    </div>
  );
};

/** "Support", plus the staff member's name when the game sends one (it sends nulls for staff today, not a deleted account). */
const staffLabel = (staff: { username: string | null; player_id: string | null } | null) => {
  const name = staff?.username ?? staff?.player_id;
  return name ? `Support · ${name}` : "Support";
};

const Kv = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4 text-sm">
    <span className="text-slate-500">{label}</span>
    <b className="text-right break-all">{children}</b>
  </div>
);

const Ticket = ({ ticketNo, onBack }: { ticketNo: string; onBack: () => void }) => {
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [loadedNo, setLoadedNo] = useState("");
  const loading = loadedNo !== ticketNo;
  const [shot, setShot] = useState<string | null>(null);
  const [log, setLog] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"in_review" | "resolved">("in_review");
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  // M21 ADM-21b Compensation: the Captain's Rename Cards, and one grant key per click.
  const [cards, setCards] = useState<number | null>(null);
  const [grantKey, setGrantKey] = useState<string | null>(null);
  const [granting, setGranting] = useState(false);

  useEffect(() => {
    let live = true;
    fetchTicketRenameCards(ticketNo)
      .then((res) => live && setCards(res.data.data.rename_cards))
      .catch(() => live && setCards(null));
    return () => {
      live = false;
    };
  }, [ticketNo]);

  /** The key stays the same while this click's dialog is open, so a retry after an error grants once. */
  const startGrant = () =>
    setGrantKey(`adm21b:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`);

  const grant = async () => {
    if (!grantKey) return;
    setGranting(true);
    try {
      const res = await grantTicketRenameCard(ticketNo, grantKey);
      setCards(res.data.data.rename_cards);
      toast.success(res.data.data.granted ? "Rename Card granted" : "Already granted for this click");
      setGrantKey(null);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setGranting(false);
    }
  };

  useEffect(() => {
    let live = true;
    fetchTicket(ticketNo)
      .then((res) => live && setTicket(res.data.data))
      .catch((error) => {
        if (!live) return;
        setTicket(null);
        toast.error(apiError(error));
      })
      .finally(() => live && setLoadedNo(ticketNo));
    return () => {
      live = false;
    };
  }, [ticketNo, reload]);

  const hasShot = !!ticket?.attachments.some((a) => a.kind === "screenshot");
  useEffect(() => {
    if (!hasShot) return;
    let url: string | null = null;
    let live = true;
    fetchTicketAttachment(ticketNo, "screenshot")
      .then((res) => {
        if (!live) return;
        url = URL.createObjectURL(res.data);
        setShot(url);
      })
      .catch((error) => live && toast.error(apiError(error)));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
      setShot(null);
    };
  }, [ticketNo, hasShot]);

  const openLog = async () => {
    try {
      const res = await fetchTicketAttachment(ticketNo, "log");
      setLog(await res.data.text());
    } catch (error) {
      toast.error(apiError(error));
    }
  };

  const send = async () => {
    setSaving(true);
    try {
      const res = await replyToTicket(ticketNo, { text: text.trim(), status });
      setTicket(res.data.data);
      setText("");
      toast.success("Reply sent");
    } catch (error) {
      toast.error(apiError(error));
      // Resolved meanwhile (e.g. another agent): show where it stands now.
      if (httpStatus(error) === 400) setReload((n) => n + 1);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <RingLoader />;
  if (!ticket) {
    return (
      <div className="p-6 flex flex-col gap-3 items-start">
        <Alert severity="warning">Ticket not found.</Alert>
        <Button onClick={onBack}>Back to Support tickets</Button>
      </div>
    );
  }

  const open = ticket.status !== "resolved";
  // A ban appeal is decided in ADM-20 (Uphold / Reverse); a plain reply here would close it with no decision.
  const appeal = ticket.source === "appeal";
  const hasLog = ticket.attachments.some((a) => a.kind === "log");
  const purchase = ticket.category === "purchases" || !!ticket.context.order_id;
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm flex flex-wrap items-start gap-2" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <div className="flex-1">
          <button type="button" className="text-sm text-blue-700 hover:underline" onClick={onBack}>
            Players · Support tickets
          </button>
          <p className="text-xl font-bold">{ticket.ticket_no} · {CATEGORY_LABELS[ticket.category]}</p>
          <p>{playerName(ticket.player)} · {ticket.player.player_id ?? "—"} · {ageOf(ticket.created_at)}</p>
        </div>
        <Chip color={ticket.over_sla ? "error" : "primary"} variant="outlined"
          label={`${SLA_LABELS[ticket.sla]} first reply${ticket.over_sla ? " · over SLA" : ""}`} />
      </div>
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div className="flex-1 min-w-0 flex flex-col gap-4 w-full">
          <Paper className="p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <span className="font-semibold">Ticket</span>
              <Chip size="small" className="ml-auto" label={STATUS_LABELS[ticket.status]} color={STATUS_COLOR[ticket.status]} />
            </div>
            <p className="font-semibold">{ticket.title}</p>
            <p className="whitespace-pre-wrap">{ticket.description}</p>
            {hasShot && (
              shot ? (
                <img src={shot} alt="Screenshot from the player" className="max-h-96 self-start rounded border border-slate-200" />
              ) : (
                <RingLoader size="sm" label="Loading screenshot" />
              )
            )}
            <Kv label="Auto-attached">
              {ticket.player.player_id ?? "—"} · {ticket.device.device} ({ticket.device.os}) · {ticket.device.app_version}
              {hasLog && (
                <>
                  {" · "}
                  <button type="button" className="text-blue-700 hover:underline" onClick={() => void openLog()}>Log</button>
                </>
              )}
            </Kv>
            {ticket.context.match_id && <Kv label="Match">{ticket.context.match_id}</Kv>}
            {ticket.suspension && (
              <Kv label="Suspension">
                {ticket.suspension.case_no} · {lengthOf(ticket.suspension)} · {ticket.suspension.status}
              </Kv>
            )}
          </Paper>
          {ticket.messages.length > 0 && (
            <Paper className="p-4 flex flex-col gap-2">
              <span className="font-semibold">Thread</span>
              {ticket.messages.map((m, i) => (
                <p key={i} className={`whitespace-pre-wrap text-sm rounded-md border px-3 py-2 ${
                  m.from === "support" ? "border-blue-200 bg-blue-50" : "border-slate-200"}`}>
                  <span className="text-slate-500">
                    {formatPushDate(m.at)} · {m.from === "support" ? staffLabel(m.staff) : "Player"}
                  </span>
                  <br />
                  {m.text}
                </p>
              ))}
            </Paper>
          )}
        </div>
        <div className="w-full lg:w-[380px] flex flex-col gap-4">
          {purchase && (
            <Paper className="p-4 flex flex-col gap-2">
              <span className="font-semibold">Purchase</span>
              <Kv label="Store order">{ticket.context.order_id ?? "—"}</Kv>
              {ticket.context.item && <Kv label="Item">{ticket.context.item}</Kv>}
              <Kv label={PURCHASE_COPY.state}>{purchaseState(ticket.purchase)}</Kv>
              {ticket.purchase?.lookup === "found" && (
                <>
                  <Kv label={PURCHASE_COPY.kind}>
                    {ticket.purchase.kind ? PURCHASE_COPY.kinds[ticket.purchase.kind] : "—"}
                    {ticket.purchase.product_id ? ` · ${ticket.purchase.product_id}` : ""}
                  </Kv>
                  {ticket.purchase.rg !== null && <Kv label={PURCHASE_COPY.rg}>{ticket.purchase.rg}</Kv>}
                  <Kv label={PURCHASE_COPY.purchased}>
                    {ticket.purchase.purchased_at ? formatPushDate(ticket.purchase.purchased_at) : "—"}
                  </Kv>
                  {ticket.purchase.refunded_at && (
                    <Kv label={PURCHASE_COPY.refunded}>{formatPushDate(ticket.purchase.refunded_at)}</Kv>
                  )}
                </>
              )}
              {ticket.purchase?.store_support_url ? (
                <Button size="small" variant="outlined" sx={{ alignSelf: "flex-start" }}
                  href={ticket.purchase.store_support_url} target="_blank" rel="noopener noreferrer">
                  {PURCHASE_COPY.link}
                </Button>
              ) : (
                <Button size="small" variant="outlined" disabled sx={{ alignSelf: "flex-start" }}
                  title={PURCHASE_COPY.linkUnset}>
                  {PURCHASE_COPY.link}
                </Button>
              )}
              <p className="text-sm text-slate-500">{PURCHASE_COPY.help}</p>
            </Paper>
          )}
          <Paper className="p-4 flex flex-col gap-3">
            <span className="font-semibold">Reply</span>
            {appeal ? (
              <Alert severity="info">
                This is a ban appeal. Reply with the decision in{" "}
                <Link className="font-semibold text-blue-700 hover:underline"
                  to={`/ban-appeals?appeal=${encodeURIComponent(ticket.ticket_no)}`}>
                  Ban appeals
                </Link>
                .
              </Alert>
            ) : open ? (
              <>
                <TextField label="Reply to the player" multiline rows={3} value={text}
                  inputProps={{ maxLength: 2000 }} onChange={(e) => setText(e.target.value)} />
                <div className="flex items-center gap-2">
                  <TextField select size="small" label="State" value={status} sx={{ minWidth: 150 }}
                    onChange={(e) => setStatus(e.target.value as "in_review" | "resolved")}>
                    <MenuItem value="in_review">In review</MenuItem>
                    <MenuItem value="resolved">Resolved</MenuItem>
                  </TextField>
                  <Button variant="contained" sx={{ ml: "auto" }} disabled={saving || !text.trim()}
                    onClick={() => void send()}>
                    Send reply
                  </Button>
                </div>
              </>
            ) : (
              <Alert severity="success">Resolved {formatPushDate(ticket.updated_at)}.</Alert>
            )}
            <p className="text-sm text-slate-500">
              Sends NT-029 by push and Inbox (kept 90 days). Transactional, exempt from caps.
            </p>
          </Paper>
          <Paper className="p-4 flex flex-col gap-2">
            <span className="font-semibold">Compensation</span>
            <Kv label="Rename Cards">{cards ?? "—"}</Kv>
            <Button variant="outlined" sx={{ alignSelf: "flex-start" }}
              disabled={!ticket.player.player_id || granting} onClick={startGrant}>
              Grant Rename Card
            </Button>
          </Paper>
          {ticket.player.player_id && (
            <Link className="text-sm text-blue-700 hover:underline"
              to={`/player-lookup?player=${encodeURIComponent(ticket.player.player_id)}`}>
              Open Player lookup
            </Link>
          )}
        </div>
      </div>
      <ConfirmDialog open={grantKey !== null} busy={granting} confirmLabel="Grant"
        title={`Grant Rename Card · ${ticket.ticket_no}`}
        onClose={() => setGrantKey(null)} onConfirm={() => void grant()}>
        {playerName(ticket.player)} gets one Rename Card. Rename Cards are support's only grant (no RC or RG).
      </ConfirmDialog>
      <MyDialog open={log !== null} onClose={() => setLog(null)} headerText={`${ticket.ticket_no} · client log`}>
        <div className="w-[min(900px,92vw)] p-6">
          <pre className="text-xs bg-slate-50 border border-slate-200 rounded-md p-3 overflow-auto max-h-[70vh] whitespace-pre-wrap">
            {log || "Empty log."}
          </pre>
        </div>
      </MyDialog>
    </div>
  );
};

export default SupportTickets;
