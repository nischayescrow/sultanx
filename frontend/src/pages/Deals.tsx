import { ROLE_LABEL } from "../lib/access/role-labels";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import { MdCheck, MdClose, MdInfoOutline } from "react-icons/md";
import PassDraftBar from "../features/battle-pass/components/PassDraftBar";
import ReasonDialog from "../components/ui/ReasonDialog";
import {
  fromRiyadhInput,
  toRiyadhInput,
} from "../features/game-config/datetime";
import { fetchStoreDealCheck } from "../features/game-config/services/game-config.service";
import {
  dailyIssues,
  dayLabel,
  rg,
  riyadhLabel,
  saleIssues,
  salePrice,
  withOverride,
  withoutOverride,
  withoutSale,
  withSale,
} from "../features/deals/deals.logic";
import {
  DAILY_BAND,
  SALES_CALENDAR,
  STORE_KEY,
  type DealCheckQuery,
  type StoreDealCheck,
  type StoreDealsConfig,
} from "../features/deals/deals.type";
import { useDealsData, type DealsData } from "../features/deals/useDealsData";
import RingLoader from "../components/common/loader/RingLoader";
import AuditLogButton from "../features/audit/components/AuditLogButton";

type TabId = "daily" | "car" | "event" | "seasonal";
type SaleForm = {
  id: string;
  startsLocal: string;
  endsLocal: string;
  items: { item: string; pct: number }[];
};

const Label = ({ children }: { children: ReactNode }) => (
  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
    {children}
  </p>
);

const Tile = ({
  title,
  value,
  note,
}: {
  title: string;
  value: ReactNode;
  note: ReactNode;
}) => (
  <Paper className="p-4 flex-1 min-w-[200px]">
    <Label>{title}</Label>
    <p className="text-2xl font-bold">{value}</p>
    <p className="text-sm text-slate-600">{note}</p>
  </Paper>
);

/** Item picker: catalog name and rarity beside the id (the game checks price and pool). */
const ItemPicker = ({
  data,
  value,
  onChange,
  label,
}: {
  data: DealsData;
  value: string;
  onChange: (code: string) => void;
  label: string;
}) => {
  const options = useMemo(
    () =>
      data.catalogList
        .filter((c) => !c.neverSold && !c.hidden && !c.placeholder)
        .map((c) => c.itemCode),
    [data.catalogList],
  );
  return (
    <Autocomplete
      freeSolo
      size="small"
      options={options}
      value={value}
      // The option label is "ID · name · rarity"; keep only the id.
      onInputChange={(_, v) => onChange(v.split("·")[0].trim().toUpperCase())}
      getOptionLabel={(code) => {
        const c = data.catalog.get(code);
        return c
          ? `${code} · ${c.name}${c.rarity ? ` · ${c.rarity}` : ""}`
          : code;
      }}
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  );
};

/** Live checks for one proposed row (the game's Discount Engine rules). */
function useDealCheck(query: DealCheckQuery | null) {
  const [res, setRes] = useState<{
    key: string;
    check: StoreDealCheck | null;
    error: boolean;
  } | null>(null);
  const key = query ? JSON.stringify(query) : "";
  useEffect(() => {
    if (!query) return;
    let live = true;
    const t = setTimeout(() => {
      fetchStoreDealCheck(query)
        .then((r) => live && setRes({ key, check: r.data.data, error: false }))
        .catch(() => live && setRes({ key, check: null, error: true }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // `key` carries the whole query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return res && res.key === key ? res : null;
}

/** Checks for the proposed row; the sign-off block sits under them (board). */
const ChecksPanel = ({
  title,
  res,
  children,
}: {
  title: string;
  res: ReturnType<typeof useDealCheck>;
  children: ReactNode;
}) => (
  <Paper className="p-4 flex-1 min-w-[320px] flex flex-col gap-3">
    <Label>Checks · {title}</Label>
    {!res ? (
      <p className="text-sm text-slate-500">
        Pick an item and a depth to run the checks.
      </p>
    ) : res.error || !res.check ? (
      <Alert severity="warning">
        The checks could not be loaded from the game.
      </Alert>
    ) : (
      <ul className="flex flex-col gap-1 text-sm">
        {res.check.checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2">
            {c.ok ? (
              <MdCheck className="text-green-700 mt-0.5 shrink-0" />
            ) : (
              <MdClose className="text-red-700 mt-0.5 shrink-0" />
            )}
            <span className={c.ok ? "" : "text-red-700"}>{c.text}</span>
          </li>
        ))}
        <li className="flex items-start gap-2 text-slate-500">
          <MdInfoOutline className="mt-0.5 shrink-0" />
          <span>Depth tests run only in A/B layer LY-03</span>
        </li>
      </ul>
    )}
    <div className="border-t border-slate-200 pt-3 flex flex-col gap-2">
      {children}
    </div>
  </Paper>
);

const Deals = () => {
  const data = useDealsData();
  const {
    loaded,
    failed,
    detail,
    working,
    draft,
    overview,
    canEdit,
    canApprove,
  } = data;
  const [tab, setTab] = useState<TabId>("daily");
  // Riyadh day (UTC+3) until the game's overview says which day it is.
  const [clientDay] = useState(() =>
    new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10),
  );
  const today = overview?.day ?? clientDay;

  // Daily Deal form.
  const [dItem, setDItem] = useState("");
  const [dPct, setDPct] = useState(25);
  const [dDay, setDDay] = useState("");
  // Seasonal Sale form.
  const [sale, setSale] = useState<SaleForm>({
    id: "SAL-01",
    startsLocal: "",
    endsLocal: "",
    items: [{ item: "", pct: 30 }],
  });
  const [saleRow, setSaleRow] = useState(0);
  const [pending, setPending] = useState<{
    next: StoreDealsConfig;
    title: string;
    note: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const dayValue = dDay || today;
  const dailyQuery: DealCheckQuery | null =
    tab === "daily" && dItem
      ? { item: dItem, instrument: "daily_deal", pct: dPct, day: dayValue }
      : null;
  const savedSale = working?.sales.some((s) => s.id === sale.id);
  const row = sale.items[saleRow];
  const saleQuery: DealCheckQuery | null =
    tab === "seasonal" && row?.item && sale.startsLocal
      ? {
          item: row.item,
          instrument: "seasonal_sale",
          pct: row.pct,
          startsAt: fromRiyadhInput(sale.startsLocal),
          endsAt: sale.endsLocal ? fromRiyadhInput(sale.endsLocal) : undefined,
          sale: savedSale ? sale.id : undefined,
          others: sale.items.filter((r, i) => i !== saleRow && r.item).length,
        }
      : null;
  const dailyCheck = useDealCheck(dailyQuery);
  const saleCheck = useDealCheck(saleQuery);

  if (failed && !loaded)
    return <p className="p-6">The store config could not be loaded.</p>;
  if (!loaded || !working || !detail) return <RingLoader />;

  const cal = SALES_CALENDAR.find((c) => c.id === sale.id);
  const dIssues = dailyIssues(dItem, dPct, dayValue, today);
  const sIssues = saleIssues(sale);
  const listName = (code: string) => data.catalog.get(code)?.name ?? code;

  const loadSale = (id: string) => {
    const s = working.sales.find((x) => x.id === id);
    setSaleRow(0);
    setSale(
      s
        ? {
            id,
            startsLocal: toRiyadhInput(s.starts_at),
            endsLocal: toRiyadhInput(s.ends_at),
            items: s.items.map((r) => ({ ...r })),
          }
        : {
            id,
            startsLocal: "",
            endsLocal: "",
            items: [{ item: "", pct: 30 }],
          },
    );
  };

  const sendDaily = () =>
    setPending({
      next: withOverride(working, {
        day: dayValue,
        item: dItem,
        depth_pct: dPct,
      }),
      title: `Daily Deal ${dayLabel(dayValue)}: ${dItem} at ${dPct}%`,
      note: `Saved as a store draft. ${ROLE_LABEL.lead} signs off items and depth before it goes live.`,
    });
  const sendSale = () =>
    setPending({
      next: withSale(working, {
        id: sale.id,
        name: cal?.name ?? sale.id,
        starts_at: fromRiyadhInput(sale.startsLocal),
        ends_at: fromRiyadhInput(sale.endsLocal),
        items: sale.items.map((r) => ({ item: r.item, pct: r.pct })),
      }),
      title: `${sale.id} · ${cal?.name ?? ""}: ${sale.items.length} item(s)`,
      note: `Saved as a store draft. ${ROLE_LABEL.lead} signs off items and depth before it goes live. Items that fail a rule at the sale start are left out by the game and logged.`,
    });

  const confirm = async (reason: string) => {
    if (!pending) return;
    setBusy(true);
    const ok = await data.saveDraft(pending.next, reason);
    setBusy(false);
    if (ok) setPending(null);
  };

  const signOff = draft
    ? draft.row.approvalRequired
      ? draft.row.approvedBy
        ? `Signed off by ${draft.row.approvedBy}`
        : "Waiting for sign-off"
      : "No deal change in the draft"
    : "Nothing sent";

  const liveRows = [
    ...(overview?.dailyDeal
      ? [
          {
            key: "dd",
            instrument: "Daily Deal",
            id: "DSC-001",
            items: `${overview.dailyDeal.itemCode} · ${listName(overview.dailyDeal.itemCode)}`,
            pct: overview.dailyDeal.pct,
            price: overview.dailyDeal.priceRg,
            list: overview.dailyDeal.listRg,
            ends: overview.dailyDeal.endsAt,
          },
        ]
      : []),
    ...(overview?.sale?.items ?? []).map((r) => ({
      key: `s-${r.itemCode}`,
      instrument: "Seasonal Sale",
      id: overview!.sale!.id,
      items: `${r.itemCode} · ${listName(r.itemCode)}`,
      pct: r.pct,
      price: r.priceRg,
      list: r.listRg,
      ends: overview!.sale!.endsAt,
    })),
  ];
  const planned = working.daily_deal.overrides.filter((o) => o.day >= today);

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-sm text-slate-500">Live ops · Discount Engine</p>
          <p className="text-xl font-bold">Deals and bundles</p>
          <p className="text-sm text-slate-600">
            RG prices only, the same for every player. Everyday deals 20–30%;
            50% is the hard cap, for seasonal sales. {ROLE_LABEL.lead} signs off items and
            depth.
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <AuditLogButton />
        </div>
      </div>

      {!canEdit && (
        <Alert severity="info">
          Your role can view the deals but not change them.
        </Alert>
      )}
      {draft && (
        <PassDraftBar
          configKey={STORE_KEY}
          draft={draft.row}
          canEdit={canEdit}
          canApprove={canApprove}
          baseVersion={data.detail?.active.version}
          onDone={() => void data.reload()}
        />
      )}
      {data.overviewFailed && (
        <Alert severity="warning">
          What is on deal now could not be loaded from the game.
        </Alert>
      )}

      <div className="flex flex-wrap gap-4">
        <Tile
          title="RG catalog on deal"
          value={overview ? `${overview.sharePct}%` : "—"}
          note={
            overview
              ? `${overview.onDeal} of ${overview.rgCatalog} RG items · cap 10% · 30% in a seasonal sale`
              : "Cap 10% · 30% in a seasonal sale"
          }
        />
        <Tile
          title="Daily Deal"
          value={
            overview?.dailyDeal
              ? `${overview.dailyDeal.pct}%`
              : working.daily_deal.enabled
                ? "None today"
                : "Off"
          }
          note={`${overview?.dailyDeal ? `${overview.dailyDeal.itemCode} · ` : ""}20–30% · 24 h · default depth ${working.daily_deal.depth_pct}%`}
        />
        <Tile
          title="Bundles"
          value="Paused"
          note="Car Set and Event Set · not at launch"
        />
        <Tile
          title="Next seasonal sale"
          value={overview?.nextSale?.id ?? "None"}
          note={
            overview?.nextSale
              ? `${overview.nextSale.name} · ${riyadhLabel(overview.nextSale.startsAt)}`
              : "No sale planned"
          }
        />
      </div>

      <Paper className="p-4 overflow-x-auto">
        <Label>Live now</Label>
        <table className="w-full text-sm" aria-label="Live deals">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Instrument</th>
              <th className="py-1 pr-4">Items</th>
              <th className="py-1 pr-4 text-right">Depth</th>
              <th className="py-1 pr-4 text-right">Price</th>
              <th className="py-1">Ends</th>
            </tr>
          </thead>
          <tbody>
            {liveRows.length === 0 ? (
              <tr className="border-t border-slate-100">
                <td colSpan={5} className="py-2 text-slate-500">
                  No deal is live.
                </td>
              </tr>
            ) : (
              liveRows.map((r) => (
                <tr key={r.key} className="border-t border-slate-100">
                  <td className="py-2 pr-4">
                    <b>{r.instrument}</b> {r.id}
                  </td>
                  <td className="py-2 pr-4">{r.items}</td>
                  <td className="py-2 pr-4 text-right">{r.pct}%</td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap">
                    {rg(r.price)}{" "}
                    <span className="text-slate-400 line-through">
                      {rg(r.list)}
                    </span>
                  </td>
                  <td className="py-2">{riyadhLabel(r.ends)}</td>
                </tr>
              ))
            )}
            {/* A5: bundles paused at launch (Discount Engine #5, DSC-002 / DSC-004). */}
            <tr className="border-t border-slate-100">
              <td className="py-2 pr-4">
                <b>Car Set · Event Set</b> DSC-002 · DSC-004
              </td>
              <td colSpan={4} className="py-2">
                <Chip size="small" variant="outlined" label="Paused at launch" />{" "}
                <span className="text-slate-600">
                  Rules kept for later (Discount Engine #17–23)
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p className="text-sm text-slate-600 mt-2">
          Sale price rounds down to the nearest 10 RG. 'Was' is the real list
          price, with % off and an exact countdown.
        </p>
      </Paper>

      <Paper className="p-4 flex flex-col gap-3">
        <Label>New deal</Label>
        <Tabs value={tab} onChange={(_, v: TabId) => setTab(v)}>
          <Tab value="daily" label="Daily Deal" />
          <Tab value="car" label="Car Set · Paused" disabled />
          <Tab value="event" label="Event Set · Paused" disabled />
          <Tab value="seasonal" label="Seasonal" />
        </Tabs>

        {tab === "daily" && (
          <div className="grid gap-3 md:grid-cols-4">
            <div>
              <ItemPicker
                data={data}
                value={dItem}
                onChange={setDItem}
                label="Item · from catalog (ADM-15)"
              />
              <p className="text-xs text-slate-500 mt-1">
                Search the item catalog; RG-priced items only.
              </p>
            </div>
            <div>
              <TextField
                size="small"
                fullWidth
                type="number"
                label="Depth (%)"
                value={dPct}
                onChange={(e) => setDPct(Number(e.target.value))}
                slotProps={{
                  htmlInput: { min: DAILY_BAND[0], max: DAILY_BAND[1] },
                }}
              />
              <p className="text-xs text-slate-500 mt-1">
                Daily Deal band 20–30%
              </p>
            </div>
            <div>
              <TextField
                size="small"
                fullWidth
                label="Sale price"
                value={
                  dailyCheck?.check?.listRg
                    ? rg(salePrice(dailyCheck.check.listRg, dPct))
                    : "—"
                }
                slotProps={{ input: { readOnly: true } }}
              />
              <p className="text-xs text-slate-500 mt-1">
                Rounded down to 10 RG
                {dailyCheck?.check?.listRg
                  ? ` · list ${rg(dailyCheck.check.listRg)}`
                  : ""}
              </p>
            </div>
            <div>
              <TextField
                size="small"
                fullWidth
                type="date"
                label="Window (Riyadh day · 24 h)"
                value={dayValue}
                onChange={(e) => setDDay(e.target.value)}
                slotProps={{
                  inputLabel: { shrink: true },
                  htmlInput: { min: today },
                }}
              />
              <p className="text-xs text-slate-500 mt-1">
                Replaces the engine's pick for that day.
              </p>
            </div>
          </div>
        )}

        {tab === "seasonal" && (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 md:grid-cols-3">
              <TextField
                select
                size="small"
                label="Sale"
                value={sale.id}
                onChange={(e) => loadSale(e.target.value)}
              >
                {SALES_CALENDAR.map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.id} · {c.name}
                    {working.sales.some((s) => s.id === c.id)
                      ? " (planned)"
                      : ""}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                type="datetime-local"
                label="Starts (Riyadh)"
                value={sale.startsLocal}
                onChange={(e) => {
                  const startsLocal = e.target.value;
                  const ends =
                    startsLocal && cal
                      ? toRiyadhInput(
                          new Date(
                            Date.parse(fromRiyadhInput(startsLocal)) +
                              cal.days * 86_400_000,
                          ).toISOString(),
                        )
                      : sale.endsLocal;
                  setSale({
                    ...sale,
                    startsLocal,
                    endsLocal: sale.endsLocal || ends,
                  });
                }}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                type="datetime-local"
                label="Ends (Riyadh)"
                value={sale.endsLocal}
                onChange={(e) =>
                  setSale({ ...sale, endsLocal: e.target.value })
                }
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </div>
            {cal && (
              <p className="text-xs text-slate-500">
                {cal.window} · {cal.days} days · up to {cal.max}%. Islamic dates
                follow the moon: confirm the window one season ahead.
              </p>
            )}
            {sale.items.map((r, i) => (
              <div
                key={i}
                className={`grid gap-3 md:grid-cols-[1fr_140px_160px_auto] items-center ${i === saleRow ? "" : "opacity-80"}`}
              >
                <div onFocus={() => setSaleRow(i)}>
                  <ItemPicker
                    data={data}
                    value={r.item}
                    label={`Item ${i + 1}`}
                    onChange={(item) =>
                      setSale({
                        ...sale,
                        items: sale.items.map((x, j) =>
                          j === i ? { ...x, item } : x,
                        ),
                      })
                    }
                  />
                </div>
                <TextField
                  size="small"
                  type="number"
                  label="Depth (%)"
                  value={r.pct}
                  onFocus={() => setSaleRow(i)}
                  onChange={(e) =>
                    setSale({
                      ...sale,
                      items: sale.items.map((x, j) =>
                        j === i ? { ...x, pct: Number(e.target.value) } : x,
                      ),
                    })
                  }
                />
                <Button
                  size="small"
                  variant={i === saleRow ? "contained" : "outlined"}
                  onClick={() => setSaleRow(i)}
                >
                  Show checks
                </Button>
                <Button
                  size="small"
                  color="error"
                  disabled={sale.items.length === 1}
                  onClick={() => {
                    setSale({
                      ...sale,
                      items: sale.items.filter((_, j) => j !== i),
                    });
                    setSaleRow(0);
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
            <div>
              <Button
                size="small"
                onClick={() =>
                  setSale({
                    ...sale,
                    items: [...sale.items, { item: "", pct: 30 }],
                  })
                }
              >
                Add item
              </Button>
            </div>
          </div>
        )}
      </Paper>

      <div className="flex flex-wrap gap-4 items-start">
        <ChecksPanel
          title={
            tab === "daily"
              ? dItem || "[item]"
              : tab === "seasonal"
                ? row?.item || "[item]"
                : "—"
          }
          res={
            tab === "daily" ? dailyCheck : tab === "seasonal" ? saleCheck : null
          }
        >
          <p className="text-sm flex justify-between gap-2 items-center">
            <span className="text-slate-600">Sign-off</span>
            <span>
              <b>{ROLE_LABEL.lead}</b> · <Chip size="small" label={signOff} />
            </span>
          </p>
          {tab === "daily" &&
            dIssues.map((t) => (
              <Alert key={t} severity="warning">
                {t}
              </Alert>
            ))}
          {tab === "seasonal" &&
            sIssues.map((t) => (
              <Alert key={t} severity="warning">
                {t}
              </Alert>
            ))}
          <Button
            fullWidth
            variant="contained"
            disabled={
              !canEdit ||
              (tab === "daily"
                ? dIssues.length > 0 || !dailyCheck?.check?.ok
                : tab === "seasonal"
                  ? sIssues.length > 0 || saleCheck?.check?.ok === false
                  : true)
            }
            onClick={tab === "daily" ? sendDaily : sendSale}
          >
            Send for sign-off
          </Button>
        </ChecksPanel>

        <Paper className="p-4 flex-1 min-w-[320px]">
          <Label>Seasonal sales</Label>
          <ul className="text-sm divide-y divide-slate-100">
            {SALES_CALENDAR.map((c) => {
              const s = working.sales.find((x) => x.id === c.id);
              return (
                <li key={c.id} className="py-2 flex justify-between gap-3">
                  <span>
                    {c.id} · {c.name.replace(/ Sale$/, "")}
                    {s && (
                      <span className="block text-xs text-slate-500">
                        {riyadhLabel(s.starts_at)} – {riyadhLabel(s.ends_at)} ·{" "}
                        {s.items.length} item(s)
                      </span>
                    )}
                  </span>
                  <span className="font-semibold whitespace-nowrap">
                    {c.days} days · up to {c.max}%
                  </span>
                </li>
              );
            })}
          </ul>
        </Paper>
      </div>

      <Paper className="p-4 overflow-x-auto">
        <Label>Planned in the store config</Label>
        <table className="w-full text-sm" aria-label="Planned deals">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Instrument</th>
              <th className="py-1 pr-4">When (Riyadh)</th>
              <th className="py-1 pr-4">Items</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {planned.length === 0 && working.sales.length === 0 && (
              <tr className="border-t border-slate-100">
                <td colSpan={4} className="py-2 text-slate-500">
                  Nothing planned. Without an override the engine picks the
                  Daily Deal each day.
                </td>
              </tr>
            )}
            {planned.map((o) => (
              <tr key={o.day} className="border-t border-slate-100">
                <td className="py-2 pr-4">Daily Deal DSC-001</td>
                <td className="py-2 pr-4">{dayLabel(o.day)}</td>
                <td className="py-2 pr-4">
                  {o.item} · {listName(o.item)} · {o.depth_pct}%
                </td>
                <td className="py-2 text-right">
                  <Button
                    size="small"
                    color="error"
                    disabled={!canEdit}
                    onClick={() =>
                      setPending({
                        next: withoutOverride(working, o.day),
                        title: `Remove the Daily Deal override for ${dayLabel(o.day)}`,
                        note: "The engine picks that day's deal again.",
                      })
                    }
                  >
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
            {working.sales.map((s) => (
              <tr key={s.id} className="border-t border-slate-100">
                <td className="py-2 pr-4">Seasonal Sale {s.id}</td>
                <td className="py-2 pr-4">
                  {riyadhLabel(s.starts_at)} – {riyadhLabel(s.ends_at)}
                </td>
                <td className="py-2 pr-4">
                  {s.items.map((r) => `${r.item} ${r.pct}%`).join(" · ")}
                </td>
                <td className="py-2 text-right whitespace-nowrap">
                  <Button
                    size="small"
                    onClick={() => {
                      setTab("seasonal");
                      loadSale(s.id);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    size="small"
                    color="error"
                    disabled={!canEdit}
                    onClick={() =>
                      setPending({
                        next: withoutSale(working, s.id),
                        title: `Remove ${s.id} · ${s.name}`,
                        note: "The sale is taken out of the store config.",
                      })
                    }
                  >
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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

export default Deals;
