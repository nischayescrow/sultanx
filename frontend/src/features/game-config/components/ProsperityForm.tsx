import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { formatPushDate } from "../../push-notification/push-notification.type";
import { fetchProsperityNextSeasonStart } from "../services/game-config.service";
import {
  PROSPERITY_SOURCES,
  type LocalizedText,
  type ProsperityChange,
  type ProsperityConfig,
  type ProsperitySource,
} from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField, Toggle } from "./fields";
import ArabicField from "./ArabicField";

const MAX_STEP = 0.05;

const indexAt = (changes: ProsperityChange[], at: number) => {
  let index = 1;
  for (const change of changes) {
    if (Date.parse(change.effective_from) <= at) index = change.index;
  }
  return index;
};

const StatementFields = ({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: LocalizedText;
  disabled: boolean;
  onChange: (next: LocalizedText) => void;
}) => (
  <div className="grid gap-2 md:grid-cols-2">
    <TextField size="small" multiline minRows={2} label={`${label} (English)`} value={value.en}
      disabled={disabled} onChange={(event) => onChange({ ...value, en: event.target.value })} />
    <ArabicField label={label} multiline value={value.ar} english={value.en}
      disabled={disabled} onChange={(ar) => onChange({ ...value, ar })} />
  </div>
);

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
const ProsperityForm = ({ value, onChange, disabled }: ConfigFormProps<ProsperityConfig>) => {
  const [nextSeason, setNextSeason] = useState<string | null | undefined>(undefined);
  const [now] = useState(() => Date.now());
  const history = value.changes.filter((c) => Date.parse(c.effective_from) <= now);
  const pending = value.changes[history.length] ?? null;
  const inForce = indexAt(value.changes, now);

  useEffect(() => {
    fetchProsperityNextSeasonStart()
      .then((res) => setNextSeason(res.data.data))
      .catch(() => setNextSeason(null));
  }, []);

  const setPending = (change: ProsperityChange | null) =>
    onChange({ ...value, changes: change ? [...history, change] : history });

  const startPending = () =>
    setPending({
      index: inForce,
      effective_from: nextSeason ?? new Date().toISOString(),
      emergency: !nextSeason,
      statement: { en: "", ar: null },
      disclosure: nextSeason ? null : { en: "", ar: null },
    });

  const step = pending ? Math.abs(pending.index - inForce) / inForce : 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-6 items-end">
        <div>
          <p className="text-sm text-slate-500">Index in force</p>
          <p className="text-3xl font-bold">{inForce.toFixed(2)}</p>
        </div>
        <div className="text-sm text-slate-600">
          Range 0.80–1.25 · max ±5 % per change · next season starts{" "}
          {nextSeason === undefined
            ? "…"
            : nextSeason
              ? formatPushDate(nextSeason)
              : "— no season calendar yet (only emergency changes)"}
        </div>
      </div>

      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <div className="flex justify-between items-center">
          <p className="font-semibold">Pending change</p>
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
          <p className="text-sm text-slate-500">No change scheduled.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-3 items-start">
              <NumberField label="New index" min={0.8} max={1.25} step={0.01}
                value={pending.index} disabled={disabled} helper={`Now ${inForce.toFixed(2)}`}
                onChange={(next) => setPending({ ...pending, index: next ?? inForce })} />
              <Toggle
                label="Emergency (takes effect now)"
                checked={pending.emergency}
                disabled={disabled}
                onChange={(next) =>
                  setPending({
                    ...pending,
                    emergency: next,
                    effective_from: next ? new Date().toISOString() : (nextSeason ?? pending.effective_from),
                    disclosure: next ? (pending.disclosure ?? { en: "", ar: null }) : null,
                  })
                }
              />
              <p className="text-sm text-slate-600 self-center">
                Takes effect {formatPushDate(pending.effective_from)}
              </p>
            </div>
            {step > MAX_STEP + 1e-9 && (
              <Alert severity="warning">
                This moves the index by {(step * 100).toFixed(1)} %; the limit is 5 %.
              </Alert>
            )}
            {!pending.emergency && !nextSeason && (
              <Alert severity="warning">
                No season calendar is set, so only an emergency change is possible.
              </Alert>
            )}
            <StatementFields label="Treasury Statement" value={pending.statement} disabled={disabled}
              onChange={(next) => setPending({ ...pending, statement: next })} />
            {pending.emergency && pending.disclosure && (
              <StatementFields label="Emergency disclosure" value={pending.disclosure}
                disabled={disabled}
                onChange={(next) => setPending({ ...pending, disclosure: next })} />
            )}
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
        <p className="font-semibold mt-2">Index applies to</p>
        <div className="flex flex-wrap">
          {PROSPERITY_SOURCES.map((source) => (
            <FormControlLabel
              key={source}
              label={source.replace("_", " ")}
              control={
                <Checkbox
                  checked={value.applies_to.includes(source)}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({
                      ...value,
                      applies_to: event.target.checked
                        ? [...value.applies_to, source]
                        : value.applies_to.filter((s) => s !== source),
                    })
                  }
                />
              }
            />
          ))}
        </div>
      </Paper>

      <Paper variant="outlined" className="p-3">
        <p className="font-semibold mb-2">Past changes</p>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">The index has always been 1.00.</p>
        ) : (
          <ul className="text-sm flex flex-col gap-1">
            {[...history].reverse().map((change) => (
              <li key={change.effective_from}>
                <span className="font-semibold">{change.index.toFixed(2)}</span> from{" "}
                {formatPushDate(change.effective_from)}
                {change.emergency ? " · emergency" : ""} · {change.statement.en}
              </li>
            ))}
          </ul>
        )}
      </Paper>
    </div>
  );
};

export default ProsperityForm;
