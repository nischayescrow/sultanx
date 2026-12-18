import { ROLE_LABEL } from "../lib/access/role-labels";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Pagination from "@mui/material/Pagination";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { MdInfoOutline } from "react-icons/md";
import type { RootState } from "../store/store";
import { StaffRole } from "../lib/access/permissions";
import ReasonDialog from "../components/ui/ReasonDialog";
import { apiError } from "../features/push-notification/push-notification.type";
import { httpStatus } from "../features/game-config/datetime";
import {
  CATALOG_PAGE_SIZE,
  fetchCatalog,
  fetchCatalogDefaults,
  saveCatalogDefaults,
} from "../features/item-catalog/services/item-catalog.service";
import {
  CATALOG_REASON_MAX,
  CATALOG_SEARCH_MAX,
  CATALOG_TABS,
  DEFAULT_ART_INFO,
  RARITY_COLOR,
  cap,
  fmtPrice,
  lifecycleLabel,
  type CatalogDefaults,
  type CatalogList,
  type CatalogRow,
  type CatalogTab,
} from "../features/item-catalog/item-catalog.type";
import RingLoader from "../components/common/loader/RingLoader";
import AuditLogButton from "../features/audit/components/AuditLogButton";

/** Price column: Rename Card packs, "Free · starter", "Not for sale" like the board. */
const priceText = (r: CatalogRow) => {
  if (r.packs?.length) {
    return r.packs.map((p) => `${p.qty} · ${p.priceRg} RG`).join(" / ");
  }
  if (r.priceRc == null && r.priceRg == null) {
    if (r.source === "starter" && !r.code.includes("-S")) return "Free · starter";
    if (r.source === "bp") return "Battle Pass only";
    return "Not for sale";
  }
  return fmtPrice(r);
};

const lifeText = (r: CatalogRow) => r.note ?? lifecycleLabel(r.lifecycle);
const lifeClass = (r: CatalogRow) =>
  r.note
    ? "text-slate-500"
    : r.lifecycle === "live"
      ? "text-emerald-700 font-semibold"
      : r.lifecycle === "scheduled"
        ? "text-sky-700"
        : r.lifecycle === "draft"
          ? "text-amber-700"
          : "text-slate-500";

/** ADM-15 › Defaults: one art-key slot (`starter.default_photo` / `starter.default_frame`). */
const DefaultSlot = ({
  label,
  configKey,
  value,
  options,
  usedIn,
  canEdit,
  onChange,
}: {
  label: string;
  configKey: string;
  value: string;
  options: string[];
  usedIn: string;
  canEdit: boolean;
  onChange: (v: string) => void;
}) => {
  const info = DEFAULT_ART_INFO[value];
  return (
    <div className="flex-1 min-w-[320px]">
      <p className="text-sm font-semibold">
        {label} · <code className="text-xs">{configKey}</code>
      </p>
      <div className="flex flex-wrap items-center gap-3 mt-1">
        <span className="font-bold">{info?.name ?? value}</span>
        <span className="text-sm text-slate-500">
          {info ? `${info.size} · ${info.what}` : "art key the client ships"}
        </span>
      </div>
      <Autocomplete
        freeSolo
        size="small"
        className="mt-2"
        disabled={!canEdit}
        options={options}
        value={value}
        onInputChange={(_, v) => onChange(v.trim().toLowerCase())}
        renderInput={(params) => <TextField {...params} label="Replace image (art key)" />}
      />
      <p className="text-xs text-slate-500 mt-1">{usedIn}</p>
    </div>
  );
};

const ItemCatalog = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canEdit = role === StaffRole.ADMIN || role === StaffRole.LIVE_OPS;
  const canEditDefaults = canEdit || role === StaffRole.DESIGN;
  const [tab, setTab] = useState<CatalogTab>("All");
  const [q, setQ] = useState("");
  const [lifecycle, setLifecycle] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<CatalogList | null>(null);
  /** Only the newest request may fill the table (fast tab clicks / typing). */
  const lastRequest = useRef(0);
  const [failed, setFailed] = useState(false);
  /** QA-005: a request is running (first load, tab, search, lifecycle or page change). */
  const [loading, setLoading] = useState(true);
  const [defaults, setDefaults] = useState<CatalogDefaults | null>(null);
  const [photo, setPhoto] = useState("");
  const [frame, setFrame] = useState("");
  const [askReason, setAskReason] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const id = ++lastRequest.current;
    setLoading(true);
    try {
      const res = await fetchCatalog({ tab, q: q.trim(), lifecycle: lifecycle || undefined, page });
      if (id !== lastRequest.current) return;
      setList(res.data);
      setFailed(false);
    } catch (error) {
      if (id !== lastRequest.current) return;
      setFailed(true);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      if (id === lastRequest.current) setLoading(false);
    }
  }, [tab, q, lifecycle, page]);

  /** A new filter starts on page 1. */
  const filterBy = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPage(1);
  };
  const pages = list ? Math.max(1, Math.ceil(list.total / CATALOG_PAGE_SIZE)) : 1;

  const loadDefaults = useCallback(async () => {
    try {
      const d = (await fetchCatalogDefaults()).data.data;
      setDefaults(d);
      setPhoto(d.default_photo ?? "");
      setFrame(d.default_frame ?? "");
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  useEffect(() => void loadDefaults(), [loadDefaults]);

  const counts = useMemo(
    () => new Map((list?.tabs ?? []).map((t) => [t.tab, t.count])),
    [list],
  );
  const defaultsChanged =
    !!defaults &&
    (photo !== (defaults.default_photo ?? "") || frame !== (defaults.default_frame ?? ""));
  const artKey = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

  const saveDefaults = async (reason: string) => {
    setBusy(true);
    try {
      const d = (await saveCatalogDefaults({ default_photo: photo, default_frame: frame, reason }))
        .data.data;
      setDefaults(d);
      toast.success(`Defaults saved (starter v${d.version})`);
      setAskReason(false);
    } catch (error) {
      toast.error(apiError(error));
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
          <p className="text-sm text-slate-500">Live ops · Item catalog</p>
          <p className="text-xl font-bold">Item catalog</p>
          <p className="text-sm text-slate-600">
            The live store catalog, seeded from the GDD Store Catalog. Item IDs are permanent:
            never reused or renumbered. Every change is logged in the Audit log (ADM-39).
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <AuditLogButton />
          <Button component={Link} to="/item-catalog/price-changes" variant="outlined">
            Price sign-off
            {list?.waitingSignOff ? (
              <Chip size="small" color="warning" label={list.waitingSignOff} className="ml-2" />
            ) : null}
          </Button>
          <Button
            component={Link}
            to="/item-catalog/edit"
            variant="contained"
            disabled={!canEdit}
          >
            New item
          </Button>
        </div>
      </div>

      {!canEdit && (
        <Alert severity="info">Your role can view the catalog but not change it.</Alert>
      )}
      {failed && !loading && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" size="small" onClick={() => void load()}>
              Retry
            </Button>
          }
        >
          The catalog could not be loaded from the game.
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Category">
        {CATALOG_TABS.map((t) => (
          <Chip
            key={t}
            label={`${t}${counts.has(t) ? ` · ${counts.get(t)}` : ""}`}
            color={t === tab ? "primary" : "default"}
            variant={t === tab ? "filled" : "outlined"}
            aria-pressed={t === tab}
            onClick={() => filterBy(setTab)(t)}
          />
        ))}
        <span className="flex-1" />
        <TextField
          size="small"
          label="Search id or name"
          value={q}
          onChange={(e) => filterBy(setQ)(e.target.value)}
          slotProps={{ htmlInput: { maxLength: CATALOG_SEARCH_MAX } }}
        />
        <TextField
          size="small"
          select
          label="Lifecycle"
          value={lifecycle}
          onChange={(e) => filterBy(setLifecycle)(e.target.value)}
          // QA-006: MUI sizing (the min-w class did not apply); "Any" shows and the label stays up.
          sx={{ minWidth: 160 }}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">Any</MenuItem>
          <MenuItem value="draft">Draft</MenuItem>
          <MenuItem value="scheduled">Scheduled</MenuItem>
          <MenuItem value="live">Live</MenuItem>
          <MenuItem value="archived">Archived</MenuItem>
        </TextField>
      </div>

      <Paper className="overflow-x-auto">
        {loading ? (
          <RingLoader label="Loading items" />
        ) : (
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left">
            <tr>
              <th className="p-2">Item ID</th>
              <th className="p-2">Name</th>
              <th className="p-2">Category</th>
              <th className="p-2">Rarity</th>
              <th className="p-2">Price</th>
              <th className="p-2">Lifecycle</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {(list?.data ?? []).map((r) => (
              <tr key={r.code} className="border-t">
                <td className="p-2 font-bold whitespace-nowrap">{r.code}</td>
                <td className="p-2">
                  {r.name}
                  {r.pending && (
                    <Chip
                      size="small"
                      color="warning"
                      variant="outlined"
                      className="ml-2"
                      label={`Price ${r.pending.status === "waiting" ? "waits for sign-off" : "signed off, after the deal"}`}
                    />
                  )}
                </td>
                <td className="p-2 whitespace-nowrap">{r.tab}</td>
                <td
                  className="p-2 whitespace-nowrap font-semibold"
                  style={{ color: RARITY_COLOR[r.rarity ?? ""] ?? "#a8b0b8" }}
                >
                  {cap(r.rarity)}
                </td>
                <td className="p-2">{priceText(r)}</td>
                <td className={`p-2 ${lifeClass(r)}`}>{lifeText(r)}</td>
                <td className="p-2">
                  <Button
                    size="small"
                    variant="outlined"
                    component={Link}
                    to={`/item-catalog/edit?code=${encodeURIComponent(r.code)}`}
                  >
                    {r.scope === "none" || !canEdit ? "View" : "Edit"}
                  </Button>
                </td>
              </tr>
            ))}
            {list && list.data.length === 0 && !failed && (
              <tr className="border-t">
                <td colSpan={7} className="p-4 text-center text-slate-500">
                  No items match{q.trim() || lifecycle || tab !== "All" ? " these filters" : ""}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        )}
        {list && !loading && (
          <div className="p-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              {list.total === 0
                ? "0 items"
                : `${(page - 1) * CATALOG_PAGE_SIZE + 1}–${Math.min(page * CATALOG_PAGE_SIZE, list.total)} of ${list.total} item${list.total === 1 ? "" : "s"}`}
            </p>
            {pages > 1 && (
              <Pagination size="small" count={pages} page={Math.min(page, pages)} onChange={(_, p) => setPage(p)} />
            )}
          </div>
        )}
      </Paper>

      <Alert severity="info" icon={<MdInfoOutline />}>
        Prices must sit inside the rarity price band (Asset Catalog · Categories). A price change
        needs {ROLE_LABEL.lead} sign-off (ADM-15c). Items already owned are never repriced or taken back. A
        price outside the band needs a GDD change first.
      </Alert>

      <Paper className="p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Defaults</p>
          <span className="flex-1" />
          <span className="text-sm text-slate-500">Garage System › Starter Loadout</span>
        </div>
        <div className="flex flex-wrap gap-6">
          <DefaultSlot
            label="Default blank photo"
            configKey="starter.default_photo"
            value={photo}
            options={["profile_100", "grey_photo"]}
            usedIn="Shown in an empty Photo slot: Garage, Mini-Card, Profile Card, Lobby card, leaderboard rows."
            canEdit={canEditDefaults}
            onChange={setPhoto}
          />
          <DefaultSlot
            label="Default blank frame"
            configKey="starter.default_frame"
            value={frame}
            options={["frame_01", "plain_frame"]}
            usedIn="Shown in an empty Photo Frame slot, same places."
            canEdit={canEditDefaults}
            onChange={setFrame}
          />
        </div>
        <p className="text-sm text-slate-500">
          Placeholders, not items: no item ID, never in inventory, never sold. Starter items
          (CHR-001, CAR-001, NFR-S01, TTL-S01, STK-S01…S12) come from the GDD and are read-only
          here. Every change is logged (ADM-39).
        </p>
        {canEditDefaults && (
          <div className="flex gap-2 justify-end">
            <Button
              disabled={!defaultsChanged}
              onClick={() => {
                setPhoto(defaults?.default_photo ?? "");
                setFrame(defaults?.default_frame ?? "");
              }}
            >
              Reset
            </Button>
            <Button
              variant="contained"
              disabled={!defaultsChanged || !artKey.test(photo) || !artKey.test(frame)}
              onClick={() => setAskReason(true)}
            >
              Save defaults
            </Button>
          </div>
        )}
      </Paper>

      <ReasonDialog
        reasonRequired
        open={askReason}
        busy={busy}
        title="Save the default photo / frame"
        confirmLabel="Save"
        maxReason={CATALOG_REASON_MAX}
        onClose={() => setAskReason(false)}
        onConfirm={(reason) => void saveDefaults(reason)}
      >
        <p className="text-sm">
          Photo <b>{photo}</b>, frame <b>{frame}</b>. Every Captain with an empty slot sees it at
          once (the client ships the art; a key it does not ship shows its built-in default).
        </p>
      </ReasonDialog>
    </div>
  );
};

export default ItemCatalog;
