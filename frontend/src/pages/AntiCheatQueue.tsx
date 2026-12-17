import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import ReasonDialog from "../components/ui/ReasonDialog";
import { StaffRole } from "../lib/access/permissions";
import type { RootState } from "../store/store";
import { MODE_NAMES } from "../features/overview/overview.type";
import {
  apiError,
  formatPushDate,
} from "../features/push-notification/push-notification.type";
import {
  AC_COPY,
  ACTION_LABELS,
  CONFIDENCE_COLOR,
  CONFIDENCE_LABELS,
  NOT_SET,
  OUTCOME_LABELS,
  OUTCOMES,
  PERIODS,
  STATUS_LABELS,
  decideFlag,
  fetchFlag,
  fetchFlagCounts,
  fetchFlags,
  layerLabel,
  type FlagCounts,
  type FlagDetail,
  type FlagOutcome,
  type FlagStatus,
  type FlagView,
} from "../features/anti-cheat/anti-cheat.type";
import {
  canRetryReclaim,
  isReversalIncomplete,
  pendingText,
  reclaimExtraLines,
} from "../features/anti-cheat/reclaim-display";
import RingLoader from "../components/common/loader/RingLoader";

const C = AC_COPY;

const playerOf = (p: { username: string | null; player_id: string | null }) =>
  p.username ?? p.player_id ?? "Deleted account";

const shortId = (id: string) => id.slice(-8).toUpperCase();

const modeOf = (mode: string) => MODE_NAMES[mode] ?? mode;

const outcomeLabel = (o: FlagOutcome) => OUTCOMES.find((x) => x.id === o)?.label ?? o;

const ConfidenceChip = ({ value }: { value: FlagView["confidence"] }) =>
  value ? (
    <Chip size="small" label={CONFIDENCE_LABELS[value]} color={CONFIDENCE_COLOR[value]} />
  ) : (
    <span className="text-slate-500">{NOT_SET}</span>
  );

const Kv = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 text-sm">
    <span className="text-slate-500">{k}</span>
    <b className="text-right">{children}</b>
  </div>
);

/**
 * ADM-19a Anti-cheat review (Admin canvas, Players; Anti-Cheat › Detection
 * layers + Enforcement) and ADM-19b Flag case (`?flag=<id>`). Layer,
 * confidence and default action come from the `anti_cheat_layers` config,
 * read-only: the reviewer never sets confidence. Decisions are Admin only
 * and need a reason (audit log).
 */
const AntiCheatQueue = () => {
  const [params, setParams] = useSearchParams();
  const flagId = params.get("flag");
  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("flag", id);
    else next.delete("flag");
    setParams(next);
  };
  return flagId ? <FlagCase key={flagId} flagId={flagId} onOpen={open} /> : <Queue onOpen={open} />;
};

const Queue = ({ onOpen }: { onOpen: (id: string) => void }) => {
  const [rows, setRows] = useState<FlagView[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<FlagCounts | null>(null);
  const [days, setDays] = useState<number>(PERIODS[0]);
  const [status, setStatus] = useState<"" | FlagStatus>("open");
  const [player, setPlayer] = useState("");
  const [applied, setApplied] = useState<{ status: "" | FlagStatus; player: string }>({ status: "open", player: "" });
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 25 });
  const query = `${applied.status}|${applied.player}|${paginationModel.page}|${paginationModel.pageSize}`;
  const [loadedQuery, setLoadedQuery] = useState("");
  const loading = loadedQuery !== query;

  useEffect(() => {
    let live = true;
    fetchFlags({
      status: applied.status || undefined,
      player_id: applied.player || undefined,
      page: paginationModel.page + 1,
      limit: paginationModel.pageSize,
    })
      .then((res) => {
        if (!live) return;
        setRows(res.data.data ?? []);
        setTotal(res.data.total ?? 0);
      })
      .catch((error) => live && toast.error(apiError(error)))
      .finally(() => live && setLoadedQuery(query));
    return () => {
      live = false;
    };
  }, [query, applied, paginationModel.page, paginationModel.pageSize]);

  useEffect(() => {
    let live = true;
    fetchFlagCounts(days)
      .then((res) => live && setCounts(res.data.data))
      .catch((error) => live && toast.error(apiError(error)));
    return () => {
      live = false;
    };
  }, [days]);

  const columns: GridColDef<FlagView>[] = [
    {
      field: "flag_id", headerName: C.colFlag, width: 130, sortable: false,
      renderCell: (p) => <Button size="small" onClick={() => onOpen(p.row.flag_id)}>{shortId(p.row.flag_id)}</Button>,
    },
    {
      field: "player", headerName: C.colPlayer, flex: 1, minWidth: 200, sortable: false,
      valueGetter: (_v, row) => `${playerOf(row.player)} · ${row.player.player_id ?? "—"}`,
    },
    { field: "mode", headerName: C.colWhere, width: 170, sortable: false, valueGetter: (_v, row) => modeOf(row.mode) },
    {
      field: "layer", headerName: C.colLayer, flex: 1, minWidth: 220, sortable: false,
      valueGetter: (_v, row) => layerLabel(row),
    },
    {
      field: "confidence", headerName: C.colConfidence, width: 130, sortable: false,
      renderCell: (p) => <ConfidenceChip value={p.row.confidence} />,
    },
    {
      field: "default_action", headerName: C.colDefault, width: 170, sortable: false,
      valueGetter: (_v, row) => (row.default_action ? ACTION_LABELS[row.default_action] : NOT_SET),
    },
  ];

  const tile = (label: string, n: number | undefined, period?: string) => (
    <Paper className="p-4 flex flex-col gap-1">
      <span className="text-sm text-slate-500">{label}</span>
      <b className="text-2xl">{n ?? "—"}</b>
      {period && <span className="text-xs text-slate-500">{period}</span>}
    </Paper>
  );

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <p className="text-sm text-slate-500">{C.crumb}</p>
        <p className="text-xl font-bold">{C.title}</p>
        <p>{C.subtitle}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {tile(C.tileOpen, counts?.open)}
        {tile(C.tileVoided, counts?.voided, C.period(days))}
        {tile(C.tileSuspended, counts?.suspended, C.period(days))}
      </div>
      <div className="flex flex-wrap gap-3">
        <TextField select size="small" label={C.filterStatus} value={status} sx={{ minWidth: 150 }}
          onChange={(e) => setStatus(e.target.value as "" | FlagStatus)}>
          <MenuItem value="">{C.all}</MenuItem>
          {(Object.keys(STATUS_LABELS) as FlagStatus[]).map((s) => (
            <MenuItem key={s} value={s}>{STATUS_LABELS[s]}</MenuItem>
          ))}
        </TextField>
        <TextField size="small" label={C.filterPlayer} value={player} sx={{ minWidth: 170 }}
          slotProps={{ htmlInput: { maxLength: 10, inputMode: "numeric" } }}
          onChange={(e) => setPlayer(e.target.value.replace(/\D/g, ""))} />
        <Button variant="outlined" onClick={() => {
          setPaginationModel((m) => ({ ...m, page: 0 }));
          setApplied({ status, player });
        }}>{C.filterApply}</Button>
        <span className="grow" />
        <TextField select size="small" label={C.filterPeriod} value={days} sx={{ minWidth: 150 }}
          onChange={(e) => setDays(Number(e.target.value))}>
          {PERIODS.map((d) => <MenuItem key={d} value={d}>{C.period(d)}</MenuItem>)}
        </TextField>
      </div>
      <Paper sx={{ height: 560 }}>
        <DataGrid rows={rows} columns={columns} loading={loading} rowCount={total}
          getRowId={(row) => row.flag_id}
          paginationMode="server" paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel} pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick />
      </Paper>
      <Alert severity="info">{C.footnote}</Alert>
    </div>
  );
};

const FlagCase = ({ flagId, onOpen }: { flagId: string; onOpen: (id: string | null) => void }) => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const isAdmin = role === StaffRole.ADMIN;
  const [flag, setFlag] = useState<FlagDetail | null>(null);
  // Why the flag did not load: null for a real 404 ("Flag not found."), else the API's message (e.g. 403).
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const key = `${flagId}|${reload}`;
  const [loadedKey, setLoadedKey] = useState("");
  const loading = loadedKey !== key;
  const [pick, setPick] = useState<FlagOutcome | null>(null);
  const [confirming, setConfirming] = useState<FlagOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [permanent, setPermanent] = useState(false);
  const [durationDays, setDurationDays] = useState("7");
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    fetchFlag(flagId)
      .then((res) => {
        if (!live) return;
        setFlag(res.data.data);
        setLoadError(null);
      })
      .catch((error) => {
        if (!live) return;
        setFlag(null);
        const status = (error as { response?: { status?: number } })?.response?.status;
        setLoadError(status === 404 ? null : apiError(error));
        toast.error(apiError(error));
      })
      .finally(() => live && setLoadedKey(key));
    return () => {
      live = false;
    };
  }, [key, flagId]);

  const durationOk = permanent || (Number.isInteger(Number(durationDays)) && Number(durationDays) >= 1 && Number(durationDays) <= 3650);

  const apply = async (outcome: FlagOutcome, reason: string) => {
    setBusy(true);
    try {
      const body =
        outcome === "suspend"
          ? {
              reason,
              permanent,
              ...(permanent ? {} : { duration_days: Number(durationDays) }),
              ...(note.trim() ? { note: note.trim() } : {}),
            }
          : { reason };
      await decideFlag(flagId, outcome, body);
      toast.success(C.done(outcomeLabel(outcome)));
      setPick(null);
    } catch (error) {
      if (isReversalIncomplete(error)) {
        // BF69: 503 REVERSAL_INCOMPLETE. The decision IS saved; one part is missing and Reclaim finishes it.
        // Not a plain failure: the flag is refreshed below and shows the missing parts and the Reclaim button.
        toast(C.incompleteToast, { icon: "⚠️", duration: 10000 });
        setPick(null);
      } else {
        // Held result, already decided, or still settling: the game says which.
        toast.error(apiError(error));
      }
    } finally {
      setBusy(false);
      setConfirming(null);
      setReload((n) => n + 1);
    }
  };

  const back = (
    <Link className="text-sm text-blue-700 hover:underline" to="/anti-cheat" onClick={(e) => {
      e.preventDefault();
      onOpen(null);
    }}>{C.caseCrumb}</Link>
  );

  if (loading) return <div className="flex-1 p-6"><RingLoader label={C.loading.replace("…", "")} /></div>;
  if (!flag) {
    return (
      <div className="flex-1 p-6 flex flex-col gap-3">
        {back}
        <Alert severity="warning">{loadError ?? C.notFound}</Alert>
      </div>
    );
  }

  const held = flag.settlement.state === "held";
  const isOpen = flag.status === "open";
  // Reclaim stays on a decided flag while RC was short (already spent) or a part is still missing (BF69).
  const retryReclaim = canRetryReclaim(flag.status, flag.reclaim);
  const missing = pendingText(flag.reclaim);

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        {back}
        <p className="text-xl font-bold">{shortId(flag.flag_id)} · {flag.layer_name ?? "—"}</p>
        <p>
          {playerOf(flag.player)} · {flag.player.player_id ?? "—"} · {C.matchLine(modeOf(flag.mode), flag.match_id)} ·{" "}
          {formatPushDate(flag.created_at)}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-2">
            <p className="font-semibold">{C.serverCheck}</p>
            {flag.findings.length === 0 && <p className="text-sm text-slate-500">{C.noFindings}</p>}
            {flag.findings.map((f, i) => (
              <div key={i} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-2 text-sm">
                <span>
                  <b>{f.rule}</b>
                  {f.layer ? ` · ${f.layer}` : ""} · {f.verdict}
                </span>
                {f.detail && <span className="text-slate-600">{f.detail}</span>}
              </div>
            ))}
            <Kv k={C.result}>{flag.settlement.state ?? "—"}</Kv>
            <Kv k={C.rcPaid}>{flag.settlement.rc_granted}</Kv>
          </Paper>
          <Paper className="p-4 flex flex-col gap-2">
            <p className="font-semibold">{C.history}</p>
            <span className="text-sm text-slate-500">{C.earlierFlags}</span>
            {flag.earlier_flags.length === 0 && <p className="text-sm">{C.none}</p>}
            {flag.earlier_flags.map((e) => (
              <div key={e.flag_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <Button size="small" onClick={() => onOpen(e.flag_id)}>{shortId(e.flag_id)}</Button>
                <span>
                  {modeOf(e.mode)} · {e.layer ?? "—"} ·{" "}
                  {e.outcome ? OUTCOME_LABELS[e.outcome] : STATUS_LABELS[e.status]} · {formatPushDate(e.created_at)}
                </span>
              </div>
            ))}
          </Paper>
        </div>
        <div className="flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-3" sx={{ border: "1px solid", borderColor: "primary.main" }}>
            <p className="font-semibold">{C.enforcement}</p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <ConfidenceChip value={flag.confidence} />
              <span>{C.defaultNote(flag.default_action ? ACTION_LABELS[flag.default_action] : NOT_SET)}</span>
            </div>
            <p className="text-xs text-slate-500">{C.confidenceNote}</p>
            {!isOpen && (
              <Alert severity="success">
                {C.decided}: {flag.outcome ? OUTCOME_LABELS[flag.outcome] : STATUS_LABELS[flag.status]}
                {flag.decided_at &&
                  ` · ${C.decidedBy(flag.decided_by?.username ?? "—", formatPushDate(flag.decided_at))}`}
                {flag.decision_reason && <><br />{flag.decision_reason}</>}
                {flag.auto_closed_reason && <><br />{flag.auto_closed_reason}</>}
              </Alert>
            )}
            {missing && (
              <Alert severity="warning">
                <b>{C.incompleteTitle}</b>
                <br />
                {missing}
              </Alert>
            )}
            {flag.reclaim && (
              <div className="flex flex-col gap-1 text-sm">
                <p>{C.reclaimLine(flag.reclaim)}</p>
                {/* BF69: LXP, Level, RXP, EXP and rank. Nothing on a flag decided before BF69. */}
                {reclaimExtraLines(flag.reclaim).map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            )}
            {isOpen &&
              OUTCOMES.map((o) => {
                const blocked = o.id === "release" && held;
                const off = !isAdmin || blocked;
                return (
                  <button key={o.id} type="button" disabled={off} aria-pressed={pick === o.id}
                    onClick={() => setPick(o.id)}
                    className={`text-left rounded-md border px-3 py-2 flex flex-col gap-1 ${
                      pick === o.id ? "border-amber-400 bg-amber-100" : "border-slate-200"
                    } ${off ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}>
                    <b className="text-sm">{o.label}</b>
                    <span className="text-xs text-slate-600">{blocked ? C.heldNote : o.text}</span>
                  </button>
                );
              })}
            {isOpen && (
              <Button variant="contained" sx={{ alignSelf: "flex-start" }} disabled={!isAdmin || !pick || busy}
                onClick={() => pick && setConfirming(pick)}>
                {C.apply}
              </Button>
            )}
            {retryReclaim && (
              <Button variant="outlined" sx={{ alignSelf: "flex-start" }} disabled={!isAdmin || busy}
                onClick={() => setConfirming("reclaim")}>
                {C.reclaimRetry}
              </Button>
            )}
            {!isAdmin && (isOpen || retryReclaim) && <p className="text-xs text-slate-500">{C.adminOnly}</p>}
            {flag.suspension && (
              <Kv k={C.suspension}>
                {flag.suspension.case_no}
                {flag.suspension.appeal && (
                  <>
                    {" · "}
                    <Link className="text-blue-700 hover:underline"
                      to={`/ban-appeals?appeal=${encodeURIComponent(flag.suspension.appeal.ticket_no)}`}>
                      {C.appeal} {flag.suspension.appeal.ticket_no}
                    </Link>
                  </>
                )}
              </Kv>
            )}
          </Paper>
          <Paper className="p-4 flex flex-col gap-2" variant="outlined">
            <p className="font-semibold">{C.playerSees}</p>
            <p className="text-sm">{C.playerSeesText}</p>
            <p className="text-xs text-slate-500">{C.playerSeesGap}</p>
          </Paper>
        </div>
      </div>
      <ReasonDialog open={!!confirming} busy={busy} reasonRequired maxReason={1000}
        title={confirming ? C.confirmTitle(outcomeLabel(confirming), shortId(flag.flag_id)) : ""}
        confirmLabel={confirming ? outcomeLabel(confirming) : C.apply}
        onClose={() => setConfirming(null)}
        onConfirm={(reason) => {
          if (!confirming) return;
          if (confirming === "suspend" && !durationOk) {
            toast.error(C.daysInvalid);
            return;
          }
          void apply(confirming, reason);
        }}>
        {confirming && <p className="text-sm">{OUTCOMES.find((o) => o.id === confirming)?.text}</p>}
        {confirming === "suspend" && (
          <div className="flex flex-col gap-3">
            <FormControlLabel label={C.suspendPermanent}
              control={<Checkbox checked={permanent} onChange={(e) => setPermanent(e.target.checked)} />} />
            {!permanent && (
              <TextField size="small" type="number" label={C.suspendDays} value={durationDays}
                error={!durationOk} slotProps={{ htmlInput: { min: 1, max: 3650 } }}
                onChange={(e) => setDurationDays(e.target.value)} />
            )}
            <TextField size="small" label={C.suspendNote} value={note} multiline minRows={2}
              slotProps={{ htmlInput: { maxLength: 1000 } }} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
      </ReasonDialog>
    </div>
  );
};

export default AntiCheatQueue;
