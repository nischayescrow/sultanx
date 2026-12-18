import { ROLE_LABEL } from "../../../lib/access/role-labels";
import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { formatPushDate } from "../../push-notification/push-notification.type";
import { fetchProsperityNextSeasonStart } from "../services/game-config.service";
import { type CarBasketRead, fetchCarBasket, lastWeek } from "../warehouse";
import {
  PROSPERITY_SOURCES,
  type LocalizedText,
  type ProsperityChange,
  type ProsperityConfig,
  type ProsperitySource,
} from "../game-config.type";
import { diffPayloads } from "../config-diff";
import {
  HISTORY_EMPTY,
  historyRows,
  indexAt,
  isRollback,
  rollbackTarget,
  stepOk,
} from "../prosperity-history";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";
import { ChecksPanel, type ConfigCheck, type ReviewInfo } from "./ReviewPanels";
import ArabicField from "./ArabicField";

const MIN_INDEX = 0.8;
const MAX_INDEX = 1.25;

/** Board copy for ADM-06a / 06b (Admin canvas config master, `pi` and `piReview`). */
export const PI_COPY = {
  title: "Prosperity Index",
  intro:
    "One global multiplier on match, mission, daily, challenge and milestone RC, applied at grant time. Cup prizes sit outside it.",
  current: "Current index",
  currentNote: "Ships at 1.00 and stays there through soft launch",
  bounds: "Bounds",
  boundsValue: "0.80–1.25",
  boundsNote: "Max ±5% per change",
  nextWindow: "Next window",
  nextWindowNote: "Season boundary",
  basket: "Car Basket Index",
  basketNote: "Median earn-days · target about 10",
  marketReview: "Market Review",
  marketReviewHelp: "Which seasonal Market Review decided this change (reference).",
  proposeIntro: "Decided in the seasonal Market Review. Takes effect at the season boundary.",
  when: "When",
  boundary: "Season boundary",
  hotfix: "Emergency hotfix",
  checksTitle: "Checks before scheduling",
  statement: "Treasury Statement",
  statementRequired: "Required",
  english: "English",
  arabic: "Arabic (optional)",
  ships: "Ships in patch notes and as NT-031 to every player's Inbox.",
  /** Ashish 2026-12-01 row 11 (Tycoon #15). */
  hotfixRule:
    "Category: Exploit only. An emergency hotfix is for an exploit, with a disclosure and the NT-031 Treasury Statement at go-live. Any other change waits for the next window (1 Feb 2027 in Season 1).",
  /** BF61 ADM-06a "Emergency change live" panel (board, Tycoon #15). */
  emergencyLive: "Emergency change live",
  emergencyLiveNote: "Shown only while one is live",
  rollbackRule:
    "ROLL BACK restores the exact value in force before this change (may pass ±5%). It is an emergency change: category Exploit, Treasury Statement required, NT-031 at go-live, Lead approval. Any other value goes through Propose change.",
  history:
    "Every change ships a Treasury Statement in patch notes and to every player's Inbox (NT-031), kept for the life of the account. Never silent. Season boundaries only. An exploit-driven emergency may be hotfixed, with disclosure.",
} as const;

/** Review change lines of ADM-06b: Live Ops edits, only LEAD approves (Lobby Config #11, BF61). */
export const PI_REVIEW: ReviewInfo = {
  applies: "At the season boundary (or at once for an emergency hotfix, with disclosure)",
  whoEdits: "Live Ops",
  approval: `${ROLE_LABEL.lead} approves before it goes live; never the login that drafted it`,
};

/** "1 Feb 2027" (server clock, Asia/Riyadh). */
const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Riyadh",
  });

const StatementFields = ({
  value,
  disabled,
  onChange,
  heading,
}: {
  value: LocalizedText;
  disabled: boolean;
  onChange: (next: LocalizedText) => void;
  heading: string;
}) => (
  <div className="flex flex-col gap-2">
    <p className="font-semibold text-sm">
      {heading} <span className="font-normal text-slate-500">· {PI_COPY.statementRequired}</span>
    </p>
    <div className="grid gap-2 md:grid-cols-2">
      <TextField size="small" multiline minRows={2} label={PI_COPY.english} value={value.en}
        disabled={disabled} onChange={(event) => onChange({ ...value, en: event.target.value })} />
      <ArabicField label={heading} fullLabel={PI_COPY.arabic} multiline value={value.ar}
        english={value.en} disabled={disabled} onChange={(ar) => onChange({ ...value, ar })} />
    </div>
  </div>
);

const blank = (t: LocalizedText | null | undefined) => !t || !t.en.trim();

/**
 * "Checks before scheduling" (ADM-06b): the four rules of the board, worked
 * out from the pending change. `nextSeason` is the season boundary the game
 * reports (null when it has none). `history` = the changes in effect; an
 * emergency ROLL BACK to the value before the last emergency change passes
 * the step check (BF61 A2-I1, Ashish 2026-12-14).
 */
export const prosperityCheckList = (
  pending: ProsperityChange | null,
  inForce: number,
  nextSeason: string | null | undefined,
  history: ProsperityChange[] = [],
): ConfigCheck[] => {
  if (!pending) return [];
  const step = Math.abs(pending.index - inForce) / inForce;
  const rollback = isRollback(pending, history);
  const atBoundary = !!nextSeason && Date.parse(pending.effective_from) === Date.parse(nextSeason);
  return [
    {
      // The game refuses PROSPERITY_NO_CHANGE when the basis points (index × 10,000) are equal.
      ok: Math.round(pending.index * 10_000) !== Math.round(inForce * 10_000),
      text: "A different value from the index in force",
      detail: `Now ${inForce.toFixed(2)}`,
    },
    {
      ok: pending.index >= MIN_INDEX - 1e-9 && pending.index <= MAX_INDEX + 1e-9,
      text: "Inside 0.80–1.25",
    },
    {
      ok: stepOk(pending, inForce, history),
      text: "Step within ±5%",
      detail: rollback
        ? `Roll back to ${pending.index.toFixed(2)}, the value before the last emergency change`
        : `${(step * 100).toFixed(1)}% from ${inForce.toFixed(2)}`,
    },
    {
      ok: pending.emergency ? !blank(pending.disclosure) && pending.category === "exploit" : atBoundary,
      text: "At a season boundary, or an emergency hotfix for an exploit, with disclosure",
    },
    { ok: !blank(pending.statement), text: "Treasury Statement written" },
  ];
};

/**
 * RC sources with their player-facing names and target income shares
 * (Tycoon Economy; Currency System: Race 43 · Contracts 28 · Daily 16 ·
 * Challenge 9 · Milestone 4). Display only (ADM-06a).
 */
const SOURCE_SHARES: { source: string; name: string; share: string; key: ProsperitySource | null }[] = [
  { source: "Ranked matches", name: "Race Income", share: "43%", key: "match" },
  { source: "Missions", name: "Contracts", share: "28%", key: "mission" },
  { source: "Daily calendar", name: "Daily Reward", share: "16%", key: "daily_bonus" },
  { source: "Drift Club challenges", name: "Challenge Prizes", share: "9%", key: "club_challenge" },
  { source: "Player Level", name: "Milestone Rewards", share: "4%", key: "milestone" },
  { source: "Official Cups", name: "Tournament Prizes", share: "Episodic", key: null },
];

/**
 * Royal Treasury Rate (Lobby_Config › Prosperity Index): the only RC lever.
 * Past changes are fixed; one pending change at a time, within ±5 % of the
 * index in force, from the next season start (or now as an emergency with a
 * disclosure), always with a Treasury Statement (English; Arabic from Phase
 * 2). Live Ops edits; every change needs LEAD approval (2026-10-22).
 */
const ProsperityForm = ({
  value,
  onChange,
  disabled,
  live,
  onBlocked,
}: ConfigFormProps<ProsperityConfig>) => {
  const [nextSeason, setNextSeason] = useState<string | null | undefined>(undefined);
  const [now] = useState(() => Date.now());
  // BF34b #3: ADM-06a Car Basket Index (warehouse, display only).
  const [basket, setBasket] = useState<CarBasketRead | null | undefined>(undefined);
  const history = value.changes.filter((c) => Date.parse(c.effective_from) <= now);
  const pending = value.changes[history.length] ?? null;
  const inForce = indexAt(value.changes, now);

  useEffect(() => {
    fetchProsperityNextSeasonStart()
      .then((res) => setNextSeason(res.data.data))
      .catch(() => setNextSeason(null));
    fetchCarBasket()
      .then((res) => setBasket(res.data.data))
      .catch(() => setBasket(null));
  }, []);
  const basketWeek = lastWeek(basket?.weeks);

  // ADM-06b "Checks before scheduling": both Save buttons stay off while a
  // check on a new or edited pending change fails (QA TC-043 / 044 / 048).
  // A pending change already saved as it is passes through (the game does
  // not check it again).
  const checkList = prosperityCheckList(pending, inForce, nextSeason, history);
  // BF61 A2-I5: History reads the saved (live) changes, scheduled ones too.
  const saved = live ?? value;
  const savedRows = historyRows(saved.changes, now);
  const nothingInEffect = savedRows.every((row) => row.scheduled);
  const backTo = rollbackTarget(history);
  // BF61 (Tycoon #15, ADM-06a): "Emergency change live" while the last saved
  // change in force is an emergency one; ROLL BACK pre-fills the value before
  // it and category Exploit (statement and disclosure are still typed).
  const savedInForce = saved.changes.filter((c) => Date.parse(c.effective_from) <= now);
  const liveEmergency = savedInForce.at(-1)?.emergency ? savedInForce.at(-1)! : null;
  const rollBackTo = rollbackTarget(savedInForce);
  const livePending = live?.changes[history.length] ?? null;
  const blocked =
    !!pending &&
    diffPayloads(livePending, pending).length > 0 &&
    checkList.some((check) => check.ok === false);
  useEffect(() => {
    onBlocked?.(blocked);
  }, [blocked, onBlocked]);
  useEffect(() => () => onBlocked?.(false), [onBlocked]);

  const setPending = (change: ProsperityChange | null) =>
    onChange({ ...value, changes: change ? [...history, change] : history });

  const startRollback = () => {
    if (rollBackTo === null) return;
    setPending({
      index: rollBackTo,
      effective_from: new Date().toISOString(),
      emergency: true,
      statement: { en: "", ar: null },
      disclosure: { en: "", ar: null },
      category: "exploit",
    });
  };

  const startPending = () =>
    setPending({
      index: inForce,
      effective_from: nextSeason ?? new Date().toISOString(),
      emergency: !nextSeason,
      statement: { en: "", ar: null },
      disclosure: nextSeason ? null : { en: "", ar: null },
      category: nextSeason ? null : "exploit",
    });

  
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-slate-600">{PI_COPY.intro}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Paper variant="outlined" className="p-3">
          <p className="text-sm text-slate-500">{PI_COPY.current}</p>
          <p className="text-3xl font-bold">{inForce.toFixed(2)}</p>
          <p className="text-xs text-slate-500">{PI_COPY.currentNote}</p>
        </Paper>
        <Paper variant="outlined" className="p-3">
          <p className="text-sm text-slate-500">{PI_COPY.bounds}</p>
          <p className="text-3xl font-bold">{PI_COPY.boundsValue}</p>
          <p className="text-xs text-slate-500">{PI_COPY.boundsNote}</p>
        </Paper>
        <Paper variant="outlined" className="p-3">
          <p className="text-sm text-slate-500">{PI_COPY.nextWindow}</p>
          <p className="text-2xl font-bold">
            {nextSeason === undefined ? "…" : nextSeason ? dayLabel(nextSeason) : "No season calendar yet"}
          </p>
          <p className="text-xs text-slate-500">{PI_COPY.nextWindowNote}</p>
        </Paper>
        <Paper variant="outlined" className="p-3">
          <p className="text-sm text-slate-500">{PI_COPY.basket}</p>
          <p className={`text-3xl font-bold ${basket?.alert ? "text-amber-600" : ""}`}>
            {basket === undefined ? "…" : basketWeek?.earn_days != null ? basketWeek.earn_days.toFixed(1) : "—"}
          </p>
          <p className="text-xs text-slate-500">{PI_COPY.basketNote}</p>
          {basket && !basket.weeks && (
            <p className="text-xs text-slate-500">Not connected yet (warehouse).</p>
          )}
          {basket?.alert && (
            <p className="text-xs text-amber-700">
              Outside {basket.band_days[0]}–{basket.band_days[1]} earn-days for 2 weeks running.
            </p>
          )}
          {basketWeek && (
            <p className="text-xs text-slate-500">
              Week {basketWeek.week} · basket {basketWeek.basket_rc.toLocaleString("en-US")} RC
            </p>
          )}
        </Paper>
      </div>

      {liveEmergency && rollBackTo !== null && (
        <Paper variant="outlined" className="p-3 flex flex-col gap-2 border-amber-400">
          <div className="flex justify-between items-center">
            <p className="font-semibold">{PI_COPY.emergencyLive}</p>
            <span className="text-xs text-slate-500">{PI_COPY.emergencyLiveNote}</span>
          </div>
          <p className="text-sm">
            Change <span className="font-semibold">{rollBackTo.toFixed(2)}</span> →{" "}
            <span className="font-semibold">{liveEmergency.index.toFixed(2)}</span> · Exploit · since{" "}
            {formatPushDate(liveEmergency.effective_from)}
          </p>
          <p className="text-xs text-slate-500">{PI_COPY.rollbackRule}</p>
          {!disabled && (
            <div>
              <Button variant="outlined" color="warning" size="small" onClick={startRollback}>
                Roll back to {rollBackTo.toFixed(2)}
              </Button>
            </div>
          )}
        </Paper>
      )}

      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <div className="flex justify-between items-center">
          <p className="font-semibold">Propose a change</p>
          {!disabled && !pending && (
            <Button variant="outlined" size="small" onClick={startPending}>
              Propose a change
            </Button>
          )}
          {!disabled && pending && (
            <Button size="small" color="error" onClick={() => setPending(null)}>
              Remove pending change
            </Button>
          )}
        </div>
        {!pending ? (
          <p className="text-sm text-slate-500">No change scheduled. {PI_COPY.proposeIntro}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-3 items-start">
              <NumberField label="New index" min={0.8} max={1.25} step={0.01}
                value={pending.index} disabled={disabled}
                helper={
                  pending.emergency && backTo !== null
                    ? `Now ${inForce.toFixed(2)} · before the last emergency change ${backTo.toFixed(2)}`
                    : `Now ${inForce.toFixed(2)}`
                }
                onChange={(next) => setPending({ ...pending, index: next ?? inForce })} />
              {/* BF34b #4 (ADM-06b): optional reference to the Market Review. */}
              <TextField size="small" label={PI_COPY.marketReview} value={pending.market_review_ref ?? ""}
                disabled={disabled} sx={{ minWidth: 260 }} helperText={PI_COPY.marketReviewHelp}
                slotProps={{ htmlInput: { maxLength: 200 } }}
                onChange={(e) => setPending({ ...pending, market_review_ref: e.target.value.trim() ? e.target.value : null })} />
              <div className="flex flex-col gap-1">
                <p className="text-sm text-slate-500">{PI_COPY.when}</p>
                <ToggleButtonGroup exclusive size="small" disabled={disabled}
                  value={pending.emergency ? "hotfix" : "boundary"}
                  onChange={(_event, next: "boundary" | "hotfix" | null) => {
                    if (!next) return;
                    const emergency = next === "hotfix";
                    setPending({
                      ...pending,
                      emergency,
                      effective_from: emergency
                        ? new Date().toISOString()
                        : (nextSeason ?? pending.effective_from),
                      disclosure: emergency ? (pending.disclosure ?? { en: "", ar: null }) : null,
                      category: emergency ? "exploit" : null,
                    });
                  }}>
                  <ToggleButton value="boundary">{PI_COPY.boundary}</ToggleButton>
                  <ToggleButton value="hotfix">{PI_COPY.hotfix}</ToggleButton>
                </ToggleButtonGroup>
                <p className="text-xs text-slate-500">
                  {pending.emergency
                    ? "Takes effect when it goes live, with a disclosure."
                    : `Next season boundary: ${nextSeason ? dayLabel(nextSeason) : "none yet"}.`}
                </p>
                <p className="text-xs text-slate-500">{PI_COPY.hotfixRule}</p>
              </div>
            </div>
            {!pending.emergency && !nextSeason && (
              <Alert severity="warning">
                No season calendar is set, so only an emergency change is possible.
              </Alert>
            )}
            <StatementFields heading={PI_COPY.statement} value={pending.statement} disabled={disabled}
              onChange={(next) => setPending({ ...pending, statement: next })} />
            {pending.emergency && pending.disclosure && (
              <StatementFields heading="Emergency disclosure" value={pending.disclosure}
                disabled={disabled}
                onChange={(next) => setPending({ ...pending, disclosure: next })} />
            )}
            <p className="text-xs text-slate-500">{PI_COPY.ships}</p>
            <ChecksPanel title={PI_COPY.checksTitle} checks={checkList} />
            <p className="text-sm text-slate-600">Logged: who, old → new, when.</p>
          </>
        )}
      </Paper>

      <Paper variant="outlined" className="p-3 flex flex-col gap-2">
        <p className="font-semibold">Per-source fine-tune (±10 %, design review)</p>
        <p className="text-sm text-slate-500">Per-source multipliers within ±10%, for surgical fixes only.</p>
        <table className="text-sm" aria-label="RC sources and target shares">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-6">Source</th>
              <th className="py-1 pr-6">Player-facing name</th>
              <th className="py-1 pr-6">Target share</th>
              <th className="py-1">Multiplier</th>
            </tr>
          </thead>
          <tbody>
            {SOURCE_SHARES.map((row) => (
              <tr key={row.name} className={`border-t border-slate-100 ${row.key ? "" : "text-slate-500"}`}>
                <td className="py-1 pr-6">{row.source}</td>
                <td className="py-1 pr-6">{row.name}</td>
                <td className="py-1 pr-6">{row.share}</td>
                <td className="py-1">
                  {row.key ? `×${value.source_fine_tune[row.key].toFixed(2)}` : "Outside the Index"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap gap-3">
          {PROSPERITY_SOURCES.map((source) => (
            <NumberField key={source} label={source.replace("_", " ")} min={0.9} max={1.1}
              step={0.01} value={value.source_fine_tune[source]} disabled={disabled}
              onChange={(next) =>
                onChange({
                  ...value,
                  source_fine_tune: { ...value.source_fine_tune, [source]: next ?? 1 },
                })
              } />
          ))}
        </div>
      </Paper>

      <Paper variant="outlined" className="p-3">
        <p className="font-semibold mb-2">History</p>
        <p className="text-xs text-slate-500 mb-2">{PI_COPY.history}</p>
        {savedRows.length > 0 && (
          <ul className="text-sm flex flex-col gap-1">
            {savedRows.map(({ change, scheduled }) => (
              <li key={change.effective_from}>
                <span className="font-semibold">{change.index.toFixed(2)}</span> from{" "}
                {formatPushDate(change.effective_from)}
                {scheduled ? " · scheduled" : ""}
                {change.emergency ? ` · emergency${change.category ? ` (${change.category})` : ""}` : ""}
                {change.market_review_ref ? ` · ${PI_COPY.marketReview}: ${change.market_review_ref}` : ""} · {change.statement.en}
              </li>
            ))}
          </ul>
        )}
        {nothingInEffect && (
          <p className="text-sm text-slate-500">{HISTORY_EMPTY}</p>
        )}
      </Paper>
    </div>
  );
};

export default ProsperityForm;
