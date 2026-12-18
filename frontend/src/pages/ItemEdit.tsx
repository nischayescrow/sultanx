import { ROLE_LABEL } from "../lib/access/role-labels";
import { useCallback, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import type { RootState } from "../store/store";
import { StaffRole } from "../lib/access/permissions";
import ReasonDialog from "../components/ui/ReasonDialog";
import { apiError } from "../features/push-notification/push-notification.type";
import { fromRiyadhInput, toRiyadhInput } from "../features/game-config/datetime";
import { riyadhLabel } from "../features/deals/deals.logic";
import {
  checkEdit,
  checkNewItem,
  createItem,
  editItem,
  fetchCatalog,
  fetchCatalogItem,
  fetchNextId,
} from "../features/item-catalog/services/item-catalog.service";
import {
  CATALOG_REASON_MAX,
  LIFECYCLE_MOVES,
  NEW_ITEM_PREFIXES,
  RARITIES,
  RARITY_COLOR,
  apiCode,
  cap,
  fmtPrice,
  lifecycleLabel,
  toMinute,
  type Band,
  type EditItemBody,
  type ItemCheck,
  type ItemDetail,
  type Lifecycle,
  type NewItemBody,
  type Rarity,
} from "../features/item-catalog/item-catalog.type";
import RingLoader from "../components/common/loader/RingLoader";

type Form = {
  prefix: string;
  name: string;
  description: string;
  rarity: Rarity;
  priceRc: string;
  priceRg: string;
  modelCode: string;
  art: string;
  lifecycle: Lifecycle;
  releaseMode: "drop" | "date";
  releaseLocal: string;
};

const EMPTY: Form = {
  prefix: "RIM",
  name: "",
  description: "",
  rarity: "rare",
  priceRc: "",
  priceRg: "",
  modelCode: "",
  art: "",
  lifecycle: "draft",
  releaseMode: "drop",
  releaseLocal: "",
};

const num = (s: string): number | null => (s.trim() === "" ? null : Number(s));

const bandText = (b: Band | undefined, rarity: string) => {
  if (!b) return "";
  const r = cap(rarity);
  const part = (x: [number, number] | null, cur: string) =>
    x ? (x[0] === x[1] ? `${x[0].toLocaleString("en-US")} ${cur}` : `${x[0].toLocaleString("en-US")} – ${x[1].toLocaleString("en-US")} ${cur}`) : null;
  const rc = part(b.rc, "RC");
  const rg = part(b.rg, "RG");
  if (b.kind === "car") return `${r} car price: ${[rc, rg].filter(Boolean).join(" / ") || "—"} (Categories)`;
  if (b.kind === "earned") return `Earned Edition: ${rc} only`;
  return `${r} band: ${[rc, rg].filter(Boolean).join(" / ") || "not sold"} (Categories)`;
};

const Kv = ({ k, v, tone }: { k: string; v: ReactNode; tone?: "ok" | "bad" | "warn" }) => (
  <div className="flex justify-between gap-3 py-1 border-b border-slate-100 text-sm">
    <span className="text-slate-600">{k}</span>
    <b className={tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : tone === "ok" ? "text-emerald-700" : ""}>
      {v}
    </b>
  </div>
);

const ItemEdit = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const code = params.get("code");
  const isNew = !code;
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canWrite = role === StaffRole.ADMIN || role === StaffRole.LIVE_OPS;

  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [nextId, setNextId] = useState<{ code: string; assetId: number } | null>(null);
  /** Bumped to fetch the next free ID again (someone else took it). */
  const [idRound, setIdRound] = useState(0);
  const [models, setModels] = useState<{ code: string; name: string }[]>([]);
  /** The last check and the exact body it was run for: a check of an older body is not shown. */
  const [checked, setChecked] = useState<{ key: string; result: ItemCheck } | null>(null);
  const [askReason, setAskReason] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Someone else saved this item first (409 CATALOG_STALE). */
  const [stale, setStale] = useState(false);
  /** QA-007: the item could not be loaded (show Retry, not a blank form). */
  const [loadFailed, setLoadFailed] = useState(false);

  const scope = isNew ? "all" : (detail?.scope ?? "none");
  const textOk = canWrite && scope !== "none";
  const allOk = canWrite && scope === "all";

  const loadDetail = useCallback(async () => {
    if (!code) return;
    try {
      setLoadFailed(false);
      const d = (await fetchCatalogItem(code)).data.data;
      setDetail(d);
      setStale(false);
      setForm({
        prefix: d.code.slice(0, 3),
        name: d.name,
        description: d.description ?? "",
        rarity: (d.rarity as Rarity) ?? "common",
        priceRc: d.priceRc == null ? "" : String(d.priceRc),
        priceRg: d.priceRg == null ? "" : String(d.priceRg),
        modelCode: d.modelCode ?? "",
        art: d.art ?? "",
        lifecycle: d.lifecycle,
        releaseMode: d.release.mode,
        releaseLocal: d.release.at ? toRiyadhInput(d.release.at) : "",
      });
    } catch (error) {
      setLoadFailed(true);
      toast.error(apiError(error));
    }
  }, [code]);

  useEffect(() => void loadDetail(), [loadDetail]);

  useEffect(() => {
    if (!isNew) return;
    let live = true;
    fetchNextId(form.prefix)
      .then((r) => live && setNextId(r.data.data))
      .catch(() => live && setNextId(null));
    return () => {
      live = false;
    };
  }, [isNew, form.prefix, idRound]);

  useEffect(() => {
    if (!isNew || form.prefix !== "CAR") return;
    // Car models are a few rows of the Cars tab: ask for the game's largest page.
    fetchCatalog({ tab: "Cars", limit: 500 })
      .then((r) =>
        setModels(r.data.data.filter((x) => x.type === "car_model").map((x) => ({ code: x.code, name: x.name }))),
      )
      .catch(() => setModels([]));
  }, [isNew, form.prefix]);

  const releaseAt =
    form.releaseMode === "date" && form.releaseLocal ? fromRiyadhInput(form.releaseLocal) || null : null;

  const newBody = useMemo<NewItemBody>(
    () => ({
      prefix: form.prefix,
      name: form.name.trim() || "-",
      description: form.description.trim() || null,
      rarity: form.rarity,
      priceRc: num(form.priceRc),
      priceRg: num(form.priceRg),
      modelCode: form.prefix === "CAR" ? form.modelCode || null : null,
      art: form.art.trim() || null,
      lifecycle: form.lifecycle === "archived" ? "draft" : (form.lifecycle as NewItemBody["lifecycle"]),
      releaseAt,
    }),
    [form, releaseAt],
  );

  /** Only what changed against the item as read (the game applies these fields). */
  const editBody = useMemo<EditItemBody | null>(() => {
    if (!detail) return null;
    const b: EditItemBody = { rev: detail.rev };
    if (form.name.trim() !== detail.name) b.name = form.name.trim();
    if ((form.description.trim() || null) !== (detail.description ?? null)) b.description = form.description.trim() || null;
    if ((form.art.trim() || null) !== (detail.art ?? null)) b.art = form.art.trim() || null;
    if (scope === "all") {
      if (form.rarity !== detail.rarity) b.rarity = form.rarity;
      if (num(form.priceRc) !== detail.priceRc) b.priceRc = num(form.priceRc);
      if (num(form.priceRg) !== detail.priceRg) b.priceRg = num(form.priceRg);
      if (form.lifecycle !== detail.lifecycle) b.lifecycle = form.lifecycle;
      // The game keeps seconds (a Live item is released "now"); the input has minutes only,
      // so compare by the minute or the form would always look changed.
      const was = detail.release.mode === "date" && detail.release.at ? toMinute(detail.release.at) : null;
      if ((releaseAt ?? null) !== was) b.releaseAt = releaseAt;
    }
    return b;
  }, [detail, form, scope, releaseAt]);
  const changed = isNew || (!!editBody && Object.keys(editBody).length > 1);
  const dirty = isNew ? JSON.stringify(form) !== JSON.stringify(EMPTY) : changed;

  /** What the Checks panel must be run for; a new ID round re-runs it too. */
  const checkKey = useMemo(
    () => (!canWrite || (!isNew && (!detail || !changed)) ? null : JSON.stringify([isNew ? newBody : editBody, idRound])),
    [canWrite, isNew, detail, changed, newBody, editBody, idRound],
  );
  const check = checked && checked.key === checkKey ? checked.result : null;
  /** Inputs changed and the game has not answered for them yet. */
  const checking = checkKey !== null && !check;

  useEffect(() => {
    if (checkKey === null) return;
    let live = true;
    const t = setTimeout(() => {
      const req = isNew ? checkNewItem(newBody) : checkEdit(detail!.code, editBody!);
      req
        .then((r) => live && setChecked({ key: checkKey, result: r.data.data }))
        .catch(
          (e) =>
            live &&
            setChecked({
              key: checkKey,
              result: { code: "", assetId: null, idOk: false, issues: [apiError(e)], warnings: [], artAttached: false, signOff: false, band: { kind: "band", rc: null, rg: null }, kit: [] },
            }),
        );
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // checkKey covers newBody / editBody / detail; the bodies are read for the request only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkKey]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const issues = check?.issues ?? [];
  const signOff = !!check?.signOff;
  /** The ID the game will give a new item: the fresh check's answer, else the next-id lookup. */
  const newCode = check?.code || nextId?.code || null;

  const save = async (reason: string) => {
    setBusy(true);
    try {
      if (isNew) {
        const res = await createItem({ ...newBody, name: form.name.trim(), reason });
        toast.success(`${res.data.data.code} added`);
        navigate(`/item-catalog/edit?code=${encodeURIComponent(res.data.data.code)}`, { replace: true });
      } else {
        const res = await editItem(detail!.code, { ...editBody!, reason });
        toast.success(res.data.priceChange ? `Saved · price sent to ${ROLE_LABEL.lead} for sign-off` : "Saved");
        setDetail(res.data.data);
        await loadDetail();
      }
      setAskReason(false);
    } catch (error) {
      const code = apiCode(error);
      if (code === "CATALOG_STALE") {
        // Someone else saved (or Bilkesh applied a price) since this page loaded.
        setStale(true);
        setAskReason(false);
      } else if (code === "CATALOG_REDROP_ONLY") {
        // Store Design #13: the Re-Drop closed or was moved since this page loaded. Refresh the stored item
        // (relist, rev) but keep the other unsaved edits; only the lifecycle goes back to what is stored.
        setAskReason(false);
        try {
          const d = (await fetchCatalogItem(detail!.code)).data.data;
          setDetail(d);
          setForm((f) => ({ ...f, lifecycle: d.lifecycle }));
        } catch {
          // The toast below still says why the save failed.
        }
      } else if (code === "CATALOG_ID_TAKEN") {
        // Another person added the same kind of item first: fetch the next free ID.
        setIdRound((n) => n + 1);
        setAskReason(false);
        toast.error("That ID was just taken by someone else. The next free ID is shown: save again.");
        return;
      }
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const band = check?.band ?? detail?.band;
  /** Moves the game allows from where the item is now. */
  const lifecycles: Lifecycle[] = useMemo(() => {
    if (isNew || !detail) return ["draft", "scheduled", "live"];
    const moves = LIFECYCLE_MOVES[detail.lifecycle] ?? [detail.lifecycle];
    // A GDD store item waiting for its drop goes Live with that drop; "Live" here would be ignored.
    if (detail.seed && detail.lifecycle === "scheduled") return moves.filter((l) => l !== "live");
    return moves;
  }, [isNew, detail]);
  /**
   * BF33 · Store Design #13: an Archived item goes Live again only through a Re-Drop, while a
   * Re-Drop that lists it is open. Otherwise "Live" is shown but disabled.
   */
  const relistBlocked = !isNew && detail?.lifecycle === "archived" && !detail.relist?.allowed;
  const relistHelp = (() => {
    if (isNew || detail?.lifecycle !== "archived") return null;
    const rd = detail.relist?.redrop ?? null;
    if (detail.relist?.allowed && rd) return `Re-Drop ${rd.id} "${rd.name}" is open: it can go Live again.`;
    if (rd) return `Goes Live again only through a Re-Drop: ${rd.id} "${rd.name}" opens ${riyadhLabel(rd.at)} (Riyadh).`;
    return "Goes Live again only through a Re-Drop (Store Design #13): add it to a Re-Drop first.";
  })();
  /**
   * A Live item on a release date can't switch to "Via a Drop": with no drop that lists it
   * (a car added here, say) the game makes it Scheduled and takes it off sale.
   */
  const lockDate = !isNew && detail?.lifecycle === "live" && detail.release.mode === "date" && form.lifecycle === "live";
  /** Local issues the game's check does not raise (shown with its issues, block Save). */
  const localIssues = [
    ...(lockDate && form.releaseMode === "drop"
      ? ["Keep a release date on a Live item: switching it to a drop can take it off sale. Archive it instead."]
      : []),
    ...(form.releaseMode === "date" && !form.releaseLocal && (isNew || scope === "all")
      ? ["Pick the release date and time (Riyadh), or choose Via a Drop."]
      : []),
  ];
  const goBack = (event: MouseEvent) => {
    if (dirty && !busy && !window.confirm("Leave without saving? Your changes to this item are lost.")) {
      event.preventDefault();
    }
  };

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm flex flex-wrap justify-between gap-3" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <div>
          <p className="text-sm text-slate-500">Live ops · Item catalog</p>
          <p className="text-xl font-bold">Item editor</p>
          <p className="text-sm text-slate-600">New item or edit. The ID is set once, from the Categories prefix, and never changes.</p>
        </div>
        <div className="flex gap-2 items-start">
          <Button component={Link} to="/item-catalog" variant="outlined" onClick={goBack}>Back to catalog</Button>
        </div>
      </div>

      {stale && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" size="small" disabled={busy} onClick={() => void loadDetail()}>
              Reload item
            </Button>
          }
        >
          {detail?.code} was changed by someone else (or a signed-off price was applied) after you opened it. Reload
          to see the latest version, then make your change again.
        </Alert>
      )}

      {!isNew && detail?.scope === "none" && (
        <Alert severity="info">{detail.code} comes from the GDD and is read-only here ({detail.note ?? "starter"}).</Alert>
      )}
      {!isNew && detail?.scope === "text" && (
        <Alert severity="info">{detail.code} is never sold: only its name, description and art change here.</Alert>
      )}
      {!canWrite && <Alert severity="info">Your role can view items but not change them.</Alert>}

      {/* QA-007: editing an item shows a loader (or Retry) until it has loaded, never the blank new-item form. */}
      {!isNew && !detail ? (
        loadFailed ? (
          <Alert
            severity="error"
            action={
              <div className="flex gap-2">
                <Button color="inherit" size="small" onClick={() => void loadDetail()}>
                  Retry
                </Button>
                <Button color="inherit" size="small" component={Link} to="/item-catalog">
                  Back to catalog
                </Button>
              </div>
            }
          >
            {code} could not be loaded from the game.
          </Alert>
        ) : (
          <Paper>
            <RingLoader label={`Loading ${code}`} />
          </Paper>
        )
      ) : (
      <div className="flex flex-wrap gap-4 items-start">
        <Paper className="p-4 flex-[2] min-w-[420px] flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Item</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <TextField
              label="Item ID"
              value={isNew ? (newCode ?? "…") : (detail?.code ?? "")}
              slotProps={{ input: { readOnly: true } }}
              helperText={isNew ? "Next free ID for the category prefix; locked after save." : `Asset id ${detail?.assetId ?? "—"} · never changes`}
            />
            <TextField label="Name (English)" value={form.name} disabled={!textOk} onChange={(e) => set("name", e.target.value)} slotProps={{ htmlInput: { maxLength: 80 } }} />
            {isNew ? (
              <TextField select label="Category · sub-category" value={form.prefix} onChange={(e) => set("prefix", e.target.value)}>
                {NEW_ITEM_PREFIXES.map((p) => (
                  <MenuItem key={p.prefix} value={p.prefix}>{p.label} ({p.prefix})</MenuItem>
                ))}
              </TextField>
            ) : (
              <TextField label="Category · sub-category" value={detail?.category ?? ""} slotProps={{ input: { readOnly: true } }} />
            )}
            <TextField select label="Rarity" value={form.rarity} disabled={!allOk || (!isNew && form.prefix === "CAR")} onChange={(e) => set("rarity", e.target.value as Rarity)}
              helperText={!isNew && form.prefix === "CAR" ? "A car's rarity sets its kit: add a new car instead." : " "}>
              {RARITIES.map((r) => (
                <MenuItem key={r} value={r}><span style={{ color: RARITY_COLOR[r] }}>{cap(r)}</span></MenuItem>
              ))}
            </TextField>
            {form.prefix === "CAR" && isNew && (
              <TextField select label="Car model" value={form.modelCode} onChange={(e) => set("modelCode", e.target.value)} helperText="Themed cars sit on a car model (MDL-###).">
                {models.map((m) => (
                  <MenuItem key={m.code} value={m.code}>{m.code} · {m.name}</MenuItem>
                ))}
              </TextField>
            )}
            <TextField label="Art" value={form.art} disabled={!textOk} onChange={(e) => set("art", e.target.value.toLowerCase())}
              helperText={isNew ? "Art key of the render + icon the client ships." : "Empty = the art of its asset id in the build."} />
            <TextField label="Price RC" type="number" value={form.priceRc} disabled={!allOk} onChange={(e) => set("priceRc", e.target.value)} helperText={band ? bandText(band, form.rarity) : " "} />
            <TextField label="Price RG" type="number" value={form.priceRg} disabled={!allOk} onChange={(e) => set("priceRg", e.target.value)} helperText=" " />
            <TextField select label="Release" value={form.releaseMode} disabled={!allOk} onChange={(e) => set("releaseMode", e.target.value as Form["releaseMode"])}
              helperText={
                lockDate
                  ? "A Live item keeps a release date: with no drop listing it, it would go off sale."
                  : !isNew && detail?.release.releasedAt
                    ? `In the store since ${riyadhLabel(detail.release.releasedAt)} (Riyadh)`
                    : isNew && form.lifecycle === "live" && form.releaseMode === "drop"
                      ? "Live with no date = released now."
                      : detail?.release.gdd
                        ? `GDD: ${detail.release.gdd}`
                        : " "
              }>
              <MenuItem value="drop" disabled={lockDate}>Via a Drop (ADM-11)</MenuItem>
              <MenuItem value="date">On a date</MenuItem>
            </TextField>
            {form.releaseMode === "date" && (
              <TextField label="Release (Riyadh time)" type="datetime-local" value={form.releaseLocal} disabled={!allOk} onChange={(e) => set("releaseLocal", e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            )}
            <TextField select label="Lifecycle" value={form.lifecycle} disabled={!allOk} onChange={(e) => set("lifecycle", e.target.value as Lifecycle)}
              helperText={
                !isNew && detail?.lifecycle === "live"
                  ? "Live items can only be archived (Captains may own them)."
                  : relistHelp
                    ? relistHelp
                    : !isNew && detail?.seed && detail.lifecycle === "scheduled"
                      ? "Goes Live with the drop that lists it."
                      : "Draft · Scheduled · Live · Archived (never deleted)."
              }>
              {(lifecycles.includes(form.lifecycle) ? lifecycles : [form.lifecycle, ...lifecycles]).map((l) => (
                <MenuItem key={l} value={l} disabled={l === "live" && relistBlocked && form.lifecycle !== "live"}>
                  {lifecycleLabel(l)}
                  {l === "live" && relistBlocked ? " · only through a Re-Drop" : ""}
                </MenuItem>
              ))}
            </TextField>
            <TextField className="md:col-span-2" label="Description" value={form.description} disabled={!textOk} onChange={(e) => set("description", e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 300 } }} />
          </div>
          {!!(detail?.kit.length || check?.kit.length) && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Kit (ships with the car, never sold alone)</p>
              <p className="text-sm">{(check?.kit.length ? check.kit : detail!.kit).map((k) => `${k.code} ${k.name}`).join(" · ")}</p>
            </div>
          )}
        </Paper>

        <Paper className="p-4 flex-1 min-w-[300px] flex flex-col gap-2 border-2 border-sky-200">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Checks</p>
          <Kv k="ID unique, prefix valid" v={isNew ? (nextId ? "OK" : "—") : "OK"} tone={isNew && !nextId ? "warn" : "ok"} />
          <Kv k="Prices inside rarity band" v={checking ? "Checking…" : !check ? "OK" : issues.length ? "No" : "OK"} tone={issues.length ? "bad" : checking ? undefined : "ok"} />
          {/* SX-76: OK only with an art key, or (saved items) a build asset id; say which. */}
          <Kv k="Art attached"
            v={form.art.trim() ? "OK · art key" : isNew ? "No art key yet" : detail?.assetId != null ? `In the build · asset ${detail.assetId}` : "No art"}
            tone={form.art.trim() || (!isNew && detail?.assetId != null) ? "ok" : "warn"} />
          <Kv k="Price change on a live item" v={checking ? "Checking…" : signOff ? "Needs sign-off → ADM-15c" : "No sign-off needed"} tone={signOff ? "warn" : undefined} />
          {[...localIssues, ...issues].map((m) => (
            <Alert key={m} severity="error" className="text-sm">{m}</Alert>
          ))}
          {(check?.warnings ?? []).map((m) => (
            <Alert key={m} severity="warning" className="text-sm">{m}</Alert>
          ))}
          {detail?.pending && (
            <Alert severity="info">
              {fmtPrice(detail.pending.to)} {detail.pending.status === "waiting" ? `waits for ${ROLE_LABEL.lead} sign-off` : `signed off; applies after the deal (${detail.pending.effectiveAt ? riyadhLabel(detail.pending.effectiveAt) : ""})`}.
            </Alert>
          )}
          <Button
            variant="contained"
            disabled={!canWrite || busy || stale || !changed || checking || issues.length > 0 || localIssues.length > 0 || (isNew && !form.name.trim())}
            onClick={() => setAskReason(true)}
          >
            {signOff ? "Save · send price for sign-off" : isNew ? "Add item" : "Save"}
          </Button>
          <p className="text-sm text-slate-500">Name, art and release changes publish at once and are logged. Price changes wait for {ROLE_LABEL.lead}.</p>
        </Paper>
      </div>
      )}

      {!isNew && !!detail?.changes.length && (
        <Paper className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Price changes</p>
          <table className="w-full text-sm">
            <thead className="text-left bg-slate-50">
              <tr><th className="p-2">Asked</th><th className="p-2">Now → New</th><th className="p-2">Reason</th><th className="p-2">Status</th></tr>
            </thead>
            <tbody>
              {detail.changes.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="p-2">{c.requestedAt ? riyadhLabel(c.requestedAt) : "—"}</td>
                  <td className="p-2">{fmtPrice(c.from)} → {fmtPrice(c.to)}</td>
                  <td className="p-2">{c.reason}</td>
                  <td className="p-2">{cap(c.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Paper>
      )}

      <ReasonDialog
        reasonRequired
        open={askReason}
        busy={busy}
        title={isNew ? `Add ${newCode ?? "item"}` : signOff ? `Send ${detail?.code} price for sign-off` : `Save ${detail?.code}`}
        confirmLabel={signOff ? "Send for sign-off" : "Save"}
        maxReason={CATALOG_REASON_MAX}
        onClose={() => setAskReason(false)}
        onConfirm={(reason) => void save(reason)}
      >
        <p className="text-sm">
          {signOff
            ? `The new price waits for ${ROLE_LABEL.lead} (ADM-15c). Owners keep the item; no refund or charge.`
            : "Kept in the audit log (ADM-39)."}
        </p>
      </ReasonDialog>
    </div>
  );
};

export default ItemEdit;
