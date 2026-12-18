import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import PassDraftBar from "../features/battle-pass/components/PassDraftBar";
import { fetchServerNow } from "../features/battle-pass/services/battle-pass.service";
import ReasonDialog from "../components/ui/ReasonDialog";
import { fetchStoreRetro } from "../features/game-config/services/game-config.service";
import { STORE_KEY, type StoreDealsConfig } from "../features/deals/deals.type";
import { useDealsData } from "../features/deals/useDealsData";
import {
  FEATURED_COPY,
  FEATURED_KINDS,
  FEATURED_LABEL,
  FEATURED_PUSH_NOTE,
  earlierCars,
  featuredPreview,
  launchOf,
  type FeaturedKind,
} from "../features/deals/featured-drop.logic";
import {
  DROPS_COPY,
  DROP_MAX_ACCESSORIES,
  DROP_MAX_CARS,
  DROP_MAX_ITEMS,
  DROP_MIN_ITEMS,
  KIT_SLOTS,
  REDROP_MAX,
  REDROP_MIN,
  addDays,
  cadenceLabel,
  dropInstant,
  dropIssues,
  dropItems,
  dropStatus,
  dropWhen,
  gstDay,
  isCar,
  kitIssue,
  nextDropId,
  pickable,
  redropDayIssue,
  thirdWeekdayOf,
  withDrop,
  withRedrop,
  withoutDrop,
  withoutRedrop,
  type DropStatus,
  type KitState,
  type StoreDrop,
  type StoreRedrop,
} from "../features/deals/drops.logic";
import { fetchCatalog, fetchCatalogItem } from "../features/item-catalog/services/item-catalog.service";
import { RARITY_COLOR, fmtPrice, type CatalogRow } from "../features/item-catalog/item-catalog.type";
import type { StoreRetro } from "../features/retro/retro.type";
import RingLoader from "../components/common/loader/RingLoader";
import AuditLogButton from "../features/audit/components/AuditLogButton";

const Label = ({ children }: { children: ReactNode }) => (
  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">{children}</p>
);

const Tile = ({ title, value, note }: { title: string; value: ReactNode; note: ReactNode }) => (
  <Paper className="p-4 flex-1 min-w-[220px]">
    <Label>{title}</Label>
    <p className="text-xl font-bold">{value}</p>
    <p className="text-sm text-slate-600">{note}</p>
  </Paper>
);

const STATUS_COLOR: Record<DropStatus, "success" | "info" | "default"> = {
  Live: "success",
  Scheduled: "info",
  Ended: "default",
};

type Pending = { title: string; note: string; next: StoreDealsConfig } | null;

/** The whole catalog (it is paged by the API), for the drop item picker. */
async function loadCatalog(): Promise<CatalogRow[]> {
  const rows: CatalogRow[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = (await fetchCatalog({ tab: "All", page, limit: 500 })).data;
    rows.push(...res.data);
    if (rows.length >= res.total || res.data.length === 0) break;
  }
  return rows;
}

/** ADM-11 Store drops (Store Design #5–9, #13): the drop calendar and the monthly Re-Drop of the game `store` key. */
const StoreDrops = () => {
  const store = useDealsData();
  const { working, draft, canEdit, canApprove } = store;
  const [catalog, setCatalog] = useState<Map<string, CatalogRow>>(new Map());
  const [now, setNow] = useState(() => Date.now());
  // SX-60: game time minus browser time, so `now` keeps moving after load (a drop going live
  // while the page is open moves from Next to Live).
  const [skew, setSkew] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now() + skew), 30_000);
    return () => window.clearInterval(t);
  }, [skew]);
  const [retro, setRetro] = useState<StoreRetro | null>(null);
  const [editing, setEditing] = useState<StoreDrop | null>(null);
  const [editDay, setEditDay] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [redropMonth, setRedropMonth] = useState("");
  const [redropDay, setRedropDay] = useState("");
  const [redropItems, setRedropItems] = useState<string[] | null>(null);
  // Row 34: kit state of each car in the editor (catalog detail), keyed by car code.
  const [kits, setKits] = useState<Map<string, KitState>>(new Map());

  const load = useCallback(async () => {
    try {
      setCatalog(new Map((await loadCatalog()).map((r) => [r.code, r])));
    } catch {
      setCatalog(new Map());
    }
    try {
      const server = Date.parse((await fetchServerNow()).data.data) || Date.now();
      setSkew(server - Date.now());
      setNow(server);
    } catch {
      setSkew(0);
      setNow(Date.now());
    }
    try {
      setRetro((await fetchStoreRetro()).data.data);
    } catch {
      setRetro(null);
    }
  }, []);

  useEffect(() => {
    // Fetches from the game API; state is set after the awaits, not in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Row 34: read each editor car's kit from the catalog detail once (the game re-checks on save).
  const editorCars = editing?.cars.join(",") ?? "";
  useEffect(() => {
    const missing = editorCars.split(",").filter((c) => c && !kits.has(c));
    if (!missing.length) return;
    void Promise.all(
      missing.map(async (code): Promise<[string, KitState]> => {
        try {
          const d = (await fetchCatalogItem(code)).data.data;
          return [code, { have: d.kit.length, want: KIT_SLOTS[d.rarity ?? ""] ?? 0 }];
        } catch {
          return [code, null];
        }
      }),
    ).then((rows) => setKits((cur) => new Map([...cur, ...rows])));
  }, [editorCars, kits]);

  const weekday = (working?.drop_weekday as number | undefined) ?? 4;
  const hourGst = (working?.drop_hour_gst as number | undefined) ?? 20;
  const drops = useMemo(
    () => [...((working?.drops as StoreDrop[] | undefined) ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    [working],
  );
  const redrops = useMemo(
    () => [...((working?.redrops as StoreRedrop[] | undefined) ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    [working],
  );
  const name = (code: string) => catalog.get(code)?.name ?? store.catalog.get(code)?.name ?? code;

  if (store.failed && !working) return <p className="p-6">The store setting could not be loaded from the game.</p>;
  if (!working) return <RingLoader />;

  // SX-60: the drop on sale now and the next scheduled one are shown apart.
  const liveDrop = [...drops].reverse().find((d) => dropStatus(d.at, now) === "Live") ?? null;
  const nextDrop = drops.find((d) => dropStatus(d.at, now) === "Scheduled") ?? null;
  const lastDay = drops.length ? gstDay(drops[drops.length - 1].at) : null;
  const weeksAhead = lastDay ? Math.max(0, Math.round((Date.parse(`${lastDay}T00:00:00Z`) - now) / (7 * 86_400_000))) : 0;
  const nextRedrop = redrops.find((r) => Date.parse(r.at) > now) ?? null;
  const launchAt = drops.length ? Date.parse(drops[0].at) : null;

  const startNew = () => {
    const day = lastDay ? addDays(lastDay, 7) : gstDay(new Date(now).toISOString());
    setIsNew(true);
    setEditDay(day);
    setEditing({ id: nextDropId(drops), name: "", cars: [], accessories: [], at: dropInstant(day, hourGst) });
  };
  const startEdit = (d: StoreDrop) => {
    setIsNew(false);
    setEditDay(gstDay(d.at));
    setEditing({ ...d, cars: [...d.cars], accessories: [...d.accessories] });
  };

  const original = editing && !isNew ? drops.find((d) => d.id === editing.id) : null;
  const editAt = (day: string) => (original && gstDay(original.at) === day ? original.at : dropInstant(day, hourGst));
  const draftDrop = editing ? { ...editing, at: editDay ? editAt(editDay) : "" } : null;
  const issues = draftDrop
    ? dropIssues(
        draftDrop,
        drops.filter((d) => d.id !== draftDrop.id),
        { weekday, hourGst, isLaunch: !!original && Date.parse(original.at) === launchAt },
      ).concat(draftDrop.cars.map((c) => kitIssue(c, kits.get(c) ?? null)).filter((t): t is string => !!t))
    : [];

  const inDrop = new Set(editing ? dropItems(editing) : []);
  const otherCars = new Set(drops.filter((d) => d.id !== editing?.id && !d.featured).flatMap((d) => d.cars));
  // BF80: an earlier-car week picks from the cars of earlier drops only (Car of the week: Drop 01 cars).
  const earlier = new Set(draftDrop ? earlierCars(drops.filter((d) => d.id !== draftDrop.id), draftDrop.at) : []);
  const pickOptions = [...catalog.values()].filter((r) =>
    editing?.featured
      ? pickable(r) &&
        !inDrop.has(r.code) &&
        earlier.has(r.code) &&
        (editing.featured !== "car_of_week" || (launchOf(drops.filter((d) => d.id !== editing.id))?.cars ?? []).includes(r.code))
      : pickable(r) && !inDrop.has(r.code) && !otherCars.has(r.code),
  );
  const setFeatured = (kind: FeaturedKind | null) =>
    setEditing((cur) =>
      cur ? { ...cur, featured: kind, cars: kind ? cur.cars.slice(0, 1) : cur.cars, accessories: kind ? [] : cur.accessories } : cur,
    );

  const add = (code: string) =>
    setEditing((cur) => {
      if (!cur) return cur;
      if (cur.featured) return isCar(code) && cur.cars.length < 1 ? { ...cur, cars: [code] } : cur;
      if (isCar(code)) {
        return cur.cars.length >= DROP_MAX_CARS ? cur : { ...cur, cars: [...cur.cars, code] };
      }
      return cur.accessories.length >= DROP_MAX_ACCESSORIES ? cur : { ...cur, accessories: [...cur.accessories, code] };
    });
  const remove = (code: string) =>
    setEditing((cur) =>
      cur ? { ...cur, cars: cur.cars.filter((c) => c !== code), accessories: cur.accessories.filter((c) => c !== code) } : cur,
    );
  const makeDebut = (code: string) =>
    setEditing((cur) => (cur ? { ...cur, cars: [code, ...cur.cars.filter((c) => c !== code)] } : cur));

  const confirm = async (reason: string) => {
    if (!pending) return;
    setBusy(true);
    const ok = await store.saveDraft(pending.next, reason);
    setBusy(false);
    if (ok) {
      setPending(null);
      setEditing(null);
      setRedropItems(null);
      await load();
    }
  };

  // Re-Drop (Surfacing #24-26): the retro's most-voted Archive items; scheduled here.
  const picks = (retro?.redropPicks ?? []).filter((p) => !p.vetoed);
  const chosen = redropItems ?? picks.slice(0, REDROP_MAX).map((p) => p.itemCode);
  const month = redropMonth || retro?.vetoMonth || "";
  // Row 34: a Re-Drop goes live on the 3rd drop weekday of its month at the drop hour.
  const redropAtDay = redropDay || (/^\d{4}-\d{2}$/.test(month) ? thirdWeekdayOf(month, weekday) : "");
  const redropDayProblem = redropAtDay ? redropDayIssue(redropAtDay, weekday) : null;
  const redropOk =
    chosen.length >= REDROP_MIN &&
    chosen.length <= REDROP_MAX &&
    /^\d{4}-\d{2}$/.test(month) &&
    !!redropAtDay &&
    redropAtDay.startsWith(month) &&
    !redropDayProblem;
  const monthName = month
    ? new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
    : "";

  const toggleRedrop = (code: string) =>
    setRedropItems(
      chosen.includes(code) ? chosen.filter((c) => c !== code) : chosen.length < REDROP_MAX ? [...chosen, code] : chosen,
    );

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-sm text-slate-500">{DROPS_COPY.breadcrumb}</p>
          <p className="text-xl font-bold">{DROPS_COPY.title}</p>
          <p className="text-sm text-slate-600">{DROPS_COPY.intro}</p>
          <p className="text-sm text-slate-600 mt-1">
            <b>{DROPS_COPY.approval}</b> {DROPS_COPY.clock}
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <AuditLogButton />
          <Button variant="contained" disabled={!canEdit || !!editing} onClick={startNew}>
            New drop
          </Button>
        </div>
      </div>

      {!canEdit && <Alert severity="info">Your role can view the drops but not change them.</Alert>}
      <Alert severity="info">{DROPS_COPY.approvalGap}</Alert>
      {draft && (
        <PassDraftBar
          configKey={STORE_KEY}
          draft={draft.row}
          canEdit={canEdit}
          canApprove={canApprove}
          baseVersion={store.detail?.active.version}
          onDone={() => void store.reload()}
        />
      )}

      <div className="flex flex-wrap gap-4">
        <Tile title="Cadence" value={cadenceLabel(weekday, hourGst)} note="Weekly · admin-config (drop_weekday, drop_hour_gst)" />
        <Tile
          title="Live now"
          value={liveDrop ? `${liveDrop.id} · ${liveDrop.name}` : "No drop live"}
          note={liveDrop ? `Went live ${dropWhen(liveDrop.at)}` : "Between drops"}
        />
        <Tile
          title="Next drop"
          value={nextDrop ? `${nextDrop.id} · ${nextDrop.name}` : "None planned"}
          note={nextDrop ? dropWhen(nextDrop.at) : "Plan the next Thursday"}
        />
        <Tile
          title="Planned to"
          value={lastDay ? dropWhen(drops[drops.length - 1].at).split(", ").slice(0, 2).join(", ") : "—"}
          note={`Target: one season ahead · ${weeksAhead} week${weeksAhead === 1 ? "" : "s"} planned`}
        />
        <Tile
          title="Re-Drop"
          value={nextRedrop ? `${nextRedrop.id} · ${nextRedrop.name}` : "Monthly"}
          note={nextRedrop ? `${dropWhen(nextRedrop.at)} · ${nextRedrop.items.length} items` : "3–5 most-voted Archive items"}
        />
      </div>

      <Paper className="p-4 overflow-x-auto">
        <table className="text-sm w-full" aria-label="Store drops">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Drop</th>
              <th className="py-1 pr-4">Go-live</th>
              <th className="py-1 pr-4">Items</th>
              <th className="py-1 pr-4">Debut</th>
              <th className="py-1 pr-4">Status</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {drops.map((d) => {
              const st = dropStatus(d.at, now);
              return (
                <tr key={d.id} className="border-t border-slate-100">
                  <td className="py-2 pr-4 font-semibold whitespace-nowrap">
                    {d.id} · {d.name}{" "}
                    {d.featured && <Chip size="small" variant="outlined" label={FEATURED_LABEL[d.featured] ?? d.featured} />}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">{dropWhen(d.at)}</td>
                  <td className="py-2 pr-4">{dropItems(d).length}</td>
                  <td className="py-2 pr-4">{d.cars[0] ? name(d.cars[0]) : "—"}</td>
                  <td className="py-2 pr-4">
                    <Chip size="small" color={STATUS_COLOR[st]} label={st} />
                  </td>
                  <td className="py-2 whitespace-nowrap">
                    <Button size="small" disabled={!canEdit || st === "Ended" || !!editing} onClick={() => startEdit(d)}>
                      Edit
                    </Button>
                    <Button
                      size="small"
                      color="error"
                      disabled={!canEdit || st !== "Scheduled" || !!editing}
                      onClick={() =>
                        setPending({
                          title: `Remove ${d.id} · ${d.name}`,
                          note: "A drop never skips a week: plan another before this one goes.",
                          next: withoutDrop(working, d.id),
                        })
                      }
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              );
            })}
            {drops.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-slate-500">
                  No drops planned.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Paper>

      {editing && draftDrop && (
        <Paper className="p-4 flex flex-col gap-3" sx={{ border: "1px solid", borderColor: "primary.light" }}>
          <Label>
            {editing.id} · {editing.name || "New drop"}
          </Label>
          <p className="text-sm text-slate-600">{DROPS_COPY.teaser}</p>
          <div className="flex flex-wrap gap-3">
            <TextField
              size="small"
              label="Drop name"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              slotProps={{ htmlInput: { maxLength: 40 } }}
            />
            <TextField
              size="small"
              type="date"
              label="Go-live day (GST)"
              value={editDay}
              onChange={(e) => setEditDay(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              helperText={editDay ? dropWhen(editAt(editDay)) : "Pick the drop weekday"}
            />
          </div>

          <div className="flex flex-col gap-1">
            <TextField
              select
              size="small"
              label={FEATURED_COPY.field}
              value={editing.featured ?? ""}
              onChange={(e) => setFeatured((e.target.value || null) as FeaturedKind | null)}
              disabled={!canEdit}
              sx={{ width: 320 }}
              slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            >
              <option value="">{FEATURED_COPY.none}</option>
              {FEATURED_KINDS.map((k) => (
                <option key={k} value={k}>
                  {FEATURED_LABEL[k]}
                </option>
              ))}
            </TextField>
            <p className="text-sm text-slate-500">{FEATURED_COPY.intro}</p>
            {editing.featured && <Alert severity="info">{FEATURED_COPY[editing.featured]}</Alert>}
            {editing.featured && (
              <Alert severity="success">
                {(() => {
                  const p = featuredPreview(editing.featured, editing.name, editing.cars[0] ? name(editing.cars[0]) : "");
                  return (
                    <>
                      <b>Players see:</b> label “{p.label}” in the Current Drop banner. <b>Push (NT-010 variant {p.variant}):</b>{" "}
                      “{p.pushTitle}” / “{p.pushBody}”, button “{p.button}”. {FEATURED_PUSH_NOTE}
                    </>
                  );
                })()}
              </Alert>
            )}
            <p className="text-sm font-semibold">
              {editing.featured ? (
                <>One earlier car · {editing.cars.length}/1</>
              ) : (
                <>
                  Items {dropItems(editing).length} of {DROP_MIN_ITEMS}–{DROP_MAX_ITEMS} · cars {editing.cars.length}/{DROP_MAX_CARS}{" "}
                  · accessories {editing.accessories.length}/{DROP_MAX_ACCESSORIES}
                </>
              )}
            </p>
            <p className="text-sm text-slate-500">{DROPS_COPY.kitRule}</p>
            {dropItems(editing).map((code, i) => {
              const row = catalog.get(code);
              return (
                <div key={code} className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-1.5 text-sm">
                  <b className="w-24">{code}</b>
                  <span className="min-w-40">{name(code)}</span>
                  <span style={{ color: row?.rarity ? RARITY_COLOR[row.rarity] : undefined }}>{row?.rarity ?? "—"}</span>
                  <span className="text-slate-500">{row ? (row.category ?? row.tab) : "not in the catalog"}</span>
                  <span>{row ? fmtPrice(row) : ""}</span>
                  {row?.limited && <Chip size="small" color="warning" label="LIMITED" />}
                  {isCar(code) && kits.has(code) && (() => {
                    const k = kits.get(code);
                    return k ? (
                      <Chip size="small" variant="outlined" color={kitIssue(code, k) ? "error" : "success"}
                        label={`Kit ${k.have}/${k.want}`} />
                    ) : (
                      <Chip size="small" variant="outlined" label="Kit not read" />
                    );
                  })()}
                  {isCar(code) && i === 0 && <Chip size="small" color="primary" label="Debut" />}
                  {isCar(code) && i !== 0 && (
                    <Button size="small" onClick={() => makeDebut(code)}>
                      Make debut
                    </Button>
                  )}
                  <Button size="small" color="error" onClick={() => remove(code)}>
                    Remove
                  </Button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-3 items-start">
            <Autocomplete
              size="small"
              sx={{ width: 420 }}
              options={pickOptions}
              value={null}
              blurOnSelect
              clearOnBlur
              getOptionLabel={(r) => `${r.code} · ${r.name}`}
              renderOption={(props, r) => (
                <li {...props} key={r.code}>
                  {r.code} · {r.name} · {r.rarity ?? "—"} · {fmtPrice(r)}
                  {r.lifecycle === "scheduled" ? " · scheduled" : ""}
                </li>
              )}
              onChange={(_, r) => r && add(r.code)}
              renderInput={(params) => (
                <TextField {...params} label="Pick from catalog (ADM-15)" helperText={DROPS_COPY.pick} />
              )}
            />
            <Button variant="outlined" disabled>
              Tag as LIMITED
            </Button>
            <Button variant="outlined" disabled>
              Teaser silhouettes
            </Button>
          </div>
          <p className="text-sm text-slate-500">{DROPS_COPY.limited}</p>
          <Alert severity="info">{DROPS_COPY.limitedGap}</Alert>

          {issues.length > 0 && (
            <ul className="text-sm flex flex-col gap-1">
              {issues.map((t) => (
                <li key={t} className="flex gap-2">
                  <b style={{ color: "#ff7868" }}>×</b>
                  {t}
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Button
              variant="contained"
              disabled={!canEdit || issues.length > 0}
              onClick={() =>
                setPending({
                  title: `${isNew ? "Add" : "Save"} ${draftDrop.id} · ${draftDrop.name}`,
                  note: `${dropItems(draftDrop).length} items, goes live ${dropWhen(draftDrop.at)}. ${DROPS_COPY.approval}`,
                  next: withDrop(working, { ...draftDrop, name: draftDrop.name.trim() }),
                })
              }
            >
              Save draft
            </Button>
            <Button onClick={() => setEditing(null)}>Discard</Button>
          </div>
        </Paper>
      )}

      <Paper className="p-4 flex flex-col gap-3">
        <Label>Re-Drop · monthly · 3–5 most-voted Archive items (picked in ADM-13, scheduled here)</Label>
        {redrops.length > 0 && (
          <div className="flex flex-col gap-1 text-sm">
            {redrops.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-1.5">
                <b>
                  {r.id} · {r.name}
                </b>
                <span>{dropWhen(r.at)}</span>
                <span className="text-slate-500">{r.items.map(name).join(", ")}</span>
                <Button
                  size="small"
                  color="error"
                  disabled={!canEdit || Date.parse(r.at) <= now}
                  onClick={() =>
                    setPending({
                      title: `Remove ${r.id}`,
                      note: "The Re-Drop leaves the calendar.",
                      next: withoutRedrop(working, r.id),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
        )}
        {!retro ? (
          <p className="text-sm text-slate-500">The Re-Drop picks could not be loaded from the game.</p>
        ) : picks.length === 0 ? (
          <p className="text-sm text-slate-500">No Archive item has votes this month.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {picks.map((p) => (
                <Chip
                  key={p.itemCode}
                  clickable={canEdit}
                  color={chosen.includes(p.itemCode) ? "primary" : "default"}
                  variant={chosen.includes(p.itemCode) ? "filled" : "outlined"}
                  onClick={canEdit ? () => toggleRedrop(p.itemCode) : undefined}
                  label={`${p.name} · ${p.votes} votes`}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-3 items-start">
              <TextField
                size="small"
                type="month"
                label="Re-Drop month"
                value={month}
                onChange={(e) => {
                  setRedropMonth(e.target.value);
                  setRedropDay("");
                }}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                type="date"
                label="Go-live day (GST)"
                value={redropAtDay}
                onChange={(e) => setRedropDay(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                error={!!redropDayProblem || (!!redropAtDay && !!month && !redropAtDay.startsWith(month))}
                helperText={
                  redropDayProblem ??
                  (redropAtDay && month && !redropAtDay.startsWith(month)
                    ? `Pick a day in ${monthName}`
                    : redropAtDay
                      ? dropWhen(dropInstant(redropAtDay, hourGst))
                      : "")
                }
              />
              <Button
                variant="contained"
                disabled={!canEdit || !redropOk}
                onClick={() =>
                  setPending({
                    title: `Schedule RD-${month}`,
                    note: `${chosen.length} items, goes live ${dropWhen(dropInstant(redropAtDay, hourGst))}. ${DROPS_COPY.approval}`,
                    next: withRedrop(working, {
                      id: `RD-${month}`,
                      name: `Re-Drop ${monthName}`.slice(0, 40),
                      at: dropInstant(redropAtDay, hourGst),
                      items: chosen,
                    }),
                  })
                }
              >
                Schedule Re-Drop
              </Button>
            </div>
            <p className="text-sm text-slate-500">
              Pick {REDROP_MIN}–{REDROP_MAX} items ({chosen.length} chosen). Vetoed items are left out here.
            </p>
            <p className="text-sm text-slate-500">{DROPS_COPY.redropTiming}</p>
          </>
        )}
      </Paper>

      <ReasonDialog
        open={!!pending}
        busy={busy}
        title={pending?.title ?? ""}
        confirmLabel="Save draft"
        onClose={() => setPending(null)}
        onConfirm={(reason) => void confirm(reason)}
      >
        <p className="text-sm">{pending?.note}</p>
      </ReasonDialog>
    </div>
  );
};

export default StoreDrops;
