import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import toast from "react-hot-toast";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import PassDraftBar from "../features/battle-pass/components/PassDraftBar";
import ReasonDialog from "../components/ui/ReasonDialog";
import MyDialog from "../components/ui/MyDialog";
import { httpStatus } from "../features/game-config/datetime";
import { apiError } from "../features/push-notification/push-notification.type";
import {
  fetchStoreRetro,
  restStoreItems,
} from "../features/game-config/services/game-config.service";
import { riyadhLabel } from "../features/deals/deals.logic";
import { STORE_KEY, type StoreDealsConfig } from "../features/deals/deals.type";
import { useDealsData } from "../features/deals/useDealsData";
import {
  CURATED_PICKS,
  PROTECTED_LABEL,
  RETRO_SLOT,
  type PedestalWeek,
  type RedropVeto,
  type StoreRetro,
} from "../features/retro/retro.type";
import RingLoader from "../components/common/loader/RingLoader";
import AuditLogButton from "../features/audit/components/AuditLogButton";

type Decision = "rest" | "keep";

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

const Stat = ({ label, value }: { label: string; value: number }) => (
  <div className="flex justify-between border-t border-slate-100 py-1.5 text-sm">
    <span>{label}</span>
    <b>{value.toLocaleString("en-US")}</b>
  </div>
);

/** The `store` payload with the curated pick for one week (replacing that week's row). */
const withPedestal = (
  cfg: StoreDealsConfig,
  row: PedestalWeek,
): StoreDealsConfig => {
  const rows = ((cfg.pedestals as PedestalWeek[] | undefined) ?? []).filter(
    (p) => Date.parse(p.week_of) !== Date.parse(row.week_of),
  );
  return {
    ...cfg,
    pedestals: [...rows, row].sort((a, b) =>
      a.week_of.localeCompare(b.week_of),
    ),
  };
};

/** The `store` payload with one more Re-Drop veto (Surfacing #25). */
const withVeto = (
  cfg: StoreDealsConfig,
  veto: RedropVeto,
): StoreDealsConfig => ({
  ...cfg,
  redrop_vetoes: [
    ...((cfg.redrop_vetoes as RedropVeto[] | undefined) ?? []),
    veto,
  ],
});

/** "5 Mar 2027" on the Riyadh clock (the retro is held on Fridays, Surfacing #28). */
const riyadhDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    timeZone: "Asia/Riyadh",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** ADM-13 Friday retro: confirm curated pedestals, approve rest candidates, check coverage (Surfacing #28). */
const SurfacingRetro = () => {
  const store = useDealsData();
  const { working, draft, canEdit, canApprove } = store;
  const [retro, setRetro] = useState<StoreRetro | null>(null);
  const [failed, setFailed] = useState(false);
  const [picks, setPicks] = useState<string[] | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState(false);
  const [vetoing, setVetoing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = (await fetchStoreRetro()).data.data;
      setRetro(data);
      setFailed(false);
      setPicks(null);
      setDecisions({});
    } catch (error) {
      setFailed(true);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    }
  }, []);

  useEffect(() => {
    // Fetches from the game API; state is set after the await, not in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Default pick: the saved one for that week, else the engine's top 2.
  const savedPick = retro?.pick?.curated ?? null;
  const selected = useMemo(
    () =>
      picks ??
      savedPick ??
      (retro?.curated ?? []).slice(0, CURATED_PICKS).map((c) => c.itemCode),
    [picks, savedPick, retro],
  );
  const toRest = Object.entries(decisions)
    .filter(([, d]) => d === "rest")
    .map(([c]) => c);
  const pickChanged =
    !!retro &&
    retro.curated.length > 0 &&
    (!savedPick || !sameSet(savedPick, selected));

  if (failed && !retro)
    return <p className="p-6">The retro could not be loaded from the game.</p>;
  if (!retro) return <RingLoader />;

  const toggle = (code: string) => {
    const cur = selected;
    if (cur.includes(code)) setPicks(cur.filter((c) => c !== code));
    else if (cur.length < CURATED_PICKS) setPicks([...cur, code]);
    else toast.error(`Pick ${CURATED_PICKS}: unpick one first`);
  };

  const confirm = async (reason: string) => {
    setBusy(true);
    let ok = true;
    if (pickChanged && working) {
      ok = await store.saveDraft(
        withPedestal(working, {
          week_of: retro.weekOf,
          mirage: retro.pick?.mirage ?? retro.mirageDefault,
          curated: selected,
        }),
        reason,
      );
    }
    if (ok && toRest.length) {
      try {
        const res = await restStoreItems(toRest, reason);
        toast.success(`${res.data.data.rested} item(s) rested for 60+ days`);
      } catch (error) {
        ok = false;
        if (httpStatus(error) !== 401) toast.error(apiError(error));
      }
    }
    setBusy(false);
    if (ok) {
      setConfirming(false);
      await load();
    }
  };

  const veto = async (reason: string) => {
    if (!vetoing || !working) return;
    setBusy(true);
    const ok = await store.saveDraft(
      withVeto(working, { month: retro.vetoMonth, item: vetoing }),
      reason,
    );
    setBusy(false);
    if (ok) {
      setVetoing(null);
      await load();
    }
  };

  const unseen = retro.longestUnseen;
  const surfacing = (working?.surfacing ?? null) as Record<
    string,
    unknown
  > | null;

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-sm text-slate-500">Live ops · Surfacing Engine</p>
          <p className="text-xl font-bold">Friday retro</p>
          <p className="text-sm text-slate-600">
            LiveOps Drop Room, {RETRO_SLOT} · {riyadhDay(retro.now)}: confirm the curated
            pedestals, approve rest candidates, check coverage.
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <AuditLogButton />
          <Button variant="outlined" onClick={() => setSettings(true)}>
            Engine settings
          </Button>
          <Button
            variant="contained"
            disabled={
              !canEdit ||
              (!pickChanged && toRest.length === 0) ||
              selected.length !== Math.min(CURATED_PICKS, retro.curated.length)
            }
            onClick={() => setConfirming(true)}
          >
            Confirm retro
          </Button>
        </div>
      </div>

      {!canEdit && (
        <Alert severity="info">
          Your role can view the retro but not change it.
        </Alert>
      )}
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
        <Tile
          title="Active car pool"
          value={retro.pools.cars}
          note={`Featured strip size set by pool · cap ${retro.pools.carCap}`}
        />
        <Tile
          title="Accessory pool"
          value={`${retro.pools.accessories} / ${retro.pools.accessoryCap}`}
          note="Cap = 80% of Souk capacity"
        />
        <Tile
          title={`${retro.guaranteeDays}-day coverage`}
          value={`${retro.coveragePct}%`}
          note={`Every item at least once per rolling ${retro.guaranteeDays} days`}
        />
        <Tile
          title="Longest unseen"
          value={unseen ? `${unseen.days} d` : "—"}
          note={`${unseen ? `${unseen.itemCode} · ` : ""}Alarm at ${retro.guaranteeDays}+ days`}
        />
      </div>

      <Paper className="p-4 flex flex-col gap-3">
        <div className="flex flex-wrap justify-between gap-2">
          <Label>
            Curated pedestals · pick {CURATED_PICKS} of {retro.curated.length} ·
            week of {riyadhLabel(retro.weekOf)}
          </Label>
          <p className="text-sm text-slate-600">
            Cars not on a pedestal for 6 weeks, top 3 by interest
          </p>
        </div>
        {retro.curated.length === 0 ? (
          <p className="text-sm text-slate-500">
            No car is eligible this week.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {retro.curated.map((c) => {
              const on = selected.includes(c.itemCode);
              return (
                <button
                  key={c.itemCode}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => toggle(c.itemCode)}
                  aria-pressed={on}
                  className={`text-left rounded border p-4 ${on ? "border-amber-400 ring-1 ring-amber-400 bg-amber-100" : "border-slate-200"}`}
                >
                  <div className="flex justify-between items-center gap-2">
                    <b>{c.name}</b>
                    <Chip
                      size="small"
                      color={on ? "primary" : "default"}
                      variant={on ? "filled" : "outlined"}
                      label={on ? "Picked" : "Not picked"}
                    />
                  </div>
                  <p className="text-sm text-slate-500 mb-2">
                    {c.itemCode} · {c.rarity ?? "—"}
                  </p>
                  <Stat label="Wishlists" value={c.wishlists} />
                  <Stat label="Test drives" value={c.testDrives} />
                  <Stat label="Item views" value={c.itemViews} />
                </button>
              );
            })}
          </div>
        )}
        <p className="text-xs text-slate-500">
          {savedPick
            ? `Saved for that week: ${savedPick.join(", ")}.`
            : "Nothing saved for that week yet."}{" "}
          Mirage pedestal: {retro.pick?.mirage ?? retro.mirageDefault ?? "none"}{" "}
          (Car Grab). The pick is a store config draft; it must be live before
          the week's drop opens.
        </p>
      </Paper>

      <Paper className="p-4 overflow-x-auto">
        <div className="flex flex-wrap justify-between gap-2">
          <Label>Rest candidates</Label>
          <p className="text-sm text-slate-600">
            Bottom 15% of category, 2 × 21-day cycles
          </p>
        </div>
        <table className="w-full text-sm" aria-label="Rest candidates">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Item</th>
              <th className="py-1 pr-4">Category</th>
              <th className="py-1 pr-4 text-right">Buys / 1k views</th>
              <th className="py-1">Decision</th>
            </tr>
          </thead>
          <tbody>
            {retro.restCandidates.length === 0 ? (
              <tr className="border-t border-slate-100">
                <td colSpan={4} className="py-2 text-slate-500">
                  No rest candidates this cycle.
                </td>
              </tr>
            ) : (
              retro.restCandidates.map((r) => (
                <tr key={r.itemCode} className="border-t border-slate-100">
                  <td className="py-2 pr-4">
                    {r.itemCode} · {r.name}
                  </td>
                  <td className="py-2 pr-4">{r.category}</td>
                  <td className="py-2 pr-4 text-right">{r.buysPer1k}</td>
                  <td className="py-2 whitespace-nowrap">
                    {r.protected ? (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={PROTECTED_LABEL[r.protected]}
                      />
                    ) : (
                      <>
                        <Button
                          size="small"
                          disabled={!canEdit}
                          variant={
                            decisions[r.itemCode] === "rest"
                              ? "contained"
                              : "outlined"
                          }
                          onClick={() =>
                            setDecisions({ ...decisions, [r.itemCode]: "rest" })
                          }
                        >
                          Rest 60 d
                        </Button>{" "}
                        <Button
                          size="small"
                          disabled={!canEdit}
                          variant={
                            decisions[r.itemCode] === "keep"
                              ? "contained"
                              : "outlined"
                          }
                          onClick={() =>
                            setDecisions({ ...decisions, [r.itemCode]: "keep" })
                          }
                        >
                          Keep
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <p className="text-xs text-slate-500 mt-2">
          Protected, never rested: items under 42 days past their drop, Earned
          Editions in their season, items in a live deal. {retro.resting}{" "}
          item(s) resting now.
        </p>
      </Paper>

      <div className="flex flex-wrap gap-4 items-start">
        <Paper
          className="p-4 flex-1 min-w-[320px]"
          sx={
            retro.coverageAlarm.length
              ? { border: "1px solid", borderColor: "error.main" }
              : undefined
          }
        >
          <Label>Coverage alarm</Label>
          {retro.coverageAlarm.length === 0 ? (
            <p className="text-sm text-slate-600">
              Every active item had a shared surfacing in the last{" "}
              {retro.guaranteeDays} days.
            </p>
          ) : (
            <ul className="text-sm flex flex-col gap-1">
              {retro.coverageAlarm.map((a) => (
                <li key={a.itemCode}>
                  <b>
                    {a.itemCode} · {a.name}
                  </b>{" "}
                  has had no shared surfacing for {a.days} days (
                  {retro.guaranteeDays}+)
                  {a.never ? ", never shared since release" : ""}. Forced into
                  the next refresh.
                </li>
              ))}
            </ul>
          )}
        </Paper>
        <Paper className="p-4 flex-1 min-w-[320px]">
          <Label>Re-Drop picks</Label>
          {retro.redropPicks.length === 0 ? (
            <p className="text-sm text-slate-500">
              No Archive item has rested 60+ days yet.
            </p>
          ) : (
            <ul className="text-sm">
              {retro.redropPicks.map((r) => (
                <li
                  key={r.itemCode}
                  className="flex justify-between items-center gap-3 border-t border-slate-100 py-2"
                >
                  <span>
                    {r.itemCode} · {r.name} · <b>{r.votes}</b> votes (
                    {r.freeVotes} free + {r.rentals} rentals) · resting since{" "}
                    {riyadhLabel(r.restedAt)}
                    {r.vetoedLastMonth && " · vetoed last month, tops the list"}
                  </span>
                  {r.vetoed ? (
                    <Chip size="small" variant="outlined" label="Vetoed" />
                  ) : (
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!canEdit || !working}
                      onClick={() => setVetoing(r.itemCode)}
                    >
                      Veto
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-slate-600 mt-2">
            Monthly, 3–5 most-voted Archive items after 60 days' rest. Live-ops
            may veto for calendar fit; a vetoed item tops next month's list.
          </p>
        </Paper>
      </div>

      <ReasonDialog
        open={confirming}
        busy={busy}
        title="Confirm the Friday retro"
        confirmLabel="Confirm"
        onClose={() => setConfirming(false)}
        onConfirm={(reason) => void confirm(reason)}
      >
        <ul className="text-sm list-disc pl-5">
          {pickChanged && (
            <li>
              Curated pedestals for the week of {riyadhLabel(retro.weekOf)}:{" "}
              {selected.join(", ")} (saved as a store config draft; make it live
              from the bar).
            </li>
          )}
          {toRest.length > 0 && (
            <li>
              Rest now: {toRest.join(", ")}. They leave the pool and lose the
              buy button for 60+ days.
            </li>
          )}
        </ul>
      </ReasonDialog>

      <ReasonDialog
        open={vetoing !== null}
        busy={busy}
        title="Veto this Re-Drop pick"
        confirmLabel="Veto"
        onClose={() => setVetoing(null)}
        onConfirm={(reason) => void veto(reason)}
      >
        <p className="text-sm">
          {vetoing} leaves this month's Re-Drop list for calendar fit and tops
          next month's list (Surfacing #25). Saved as a store config draft; make
          it live from the bar.
        </p>
      </ReasonDialog>

      <MyDialog
        open={settings}
        onClose={() => setSettings(false)}
        headerText="Surfacing engine settings"
      >
        <div className="w-[min(560px,92vw)] p-6 flex flex-col gap-3">
          <p className="text-sm text-slate-600">
            Current store.surfacing values (Surfacing #27). Editing them here is
            not built yet.
          </p>
          {surfacing ? (
            <table className="text-sm">
              <tbody>
                {Object.entries(surfacing).map(([k, v]) => (
                  <tr key={k} className="border-t border-slate-100">
                    <td className="py-1 pr-4 font-mono">{k}</td>
                    <td className="py-1">
                      {typeof v === "object" ? JSON.stringify(v) : String(v)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-500">
              The store config is not loaded.
            </p>
          )}
        </div>
      </MyDialog>
    </div>
  );
};

export default SurfacingRetro;
