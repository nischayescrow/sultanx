import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import ButtonGroup from "@mui/material/ButtonGroup";
import Paper from "@mui/material/Paper";
import { fetchGameConfigKey } from "../services/game-config.service";
import type { EconomyConfig, MissionBoardsConfig, MissionDef } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";
import PassPicker from "../../battle-pass/components/PassPicker";

import { LAST_TIER_BPXP, PASS_RC } from "../missionBoardChecks";

const TASK: Record<MissionDef["task_type"], string> = {
  SR1: "SR1 · Play Time",
  SR2: "SR2 · Drift Point",
  SR3: "SR3 · Best Single Drift",
  SR4: "SR4 · Top Speed",
  SR5: "SR5 · Match Result",
  SR6: "SR6 · Win Streak",
};
const MODE: Record<MissionDef["mode"], string> = {
  drift_duel: "Drift Duel",
  elimination: "Elimination",
  drift_club: "Drift Club",
  training: "Training",
};
const MATCH: Record<MissionDef["match_type"], string> = {
  single_match: "Single Match",
  cumulative: "Cumulative",
};
const DIFF: Record<MissionDef["difficulty"], string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

/** Week of the pass board (1–4) for a weekly week or a daily day. */
const weekOf = (m: MissionDef, firstWeek: number, firstDay: number) =>
  m.type === "weekly" ? m.index - firstWeek + 1 : Math.floor((m.index - firstDay) / 7) + 1;

/**
 * ADM-48 Mission boards (`mission_boards` key; Design or Admin edit; the
 * Live Ops manager approves a live pass). BPXP is editable per mission; the
 * tasks, targets and texts are the GDD board (read-only); RC is read-only
 * from Economy values (ADM-42) by difficulty.
 */
const MissionBoardsForm = ({ value, onChange, disabled }: ConfigFormProps<MissionBoardsConfig>) => {
  const [passIdx, setPassIdx] = useState(0);
  const [board, setBoard] = useState<"daily" | "weekly">("daily");
  const [week, setWeek] = useState(1);
  const [rcTable, setRcTable] = useState<EconomyConfig["mission_rc_table"] | null>(null);

  useEffect(() => {
    fetchGameConfigKey<EconomyConfig>("economy")
      .then((res) => setRcTable(res.data.data.active.payload.mission_rc_table ?? null))
      .catch(() => setRcTable(null));
  }, []);

  const pass = value.passes[passIdx];
  const missions = useMemo(() => pass?.missions ?? [], [pass]);
  /** Every pass below what tier 30 needs (the game refuses the whole key if any is), not just the open tab. */
  const short = useMemo(
    () =>
      value.passes
        .map((p) => ({ id: p.pass_id, name: p.name, bpxp: p.missions.reduce((n, m) => n + m.bpxp, 0) }))
        .filter((p) => p.bpxp < LAST_TIER_BPXP),
    [value.passes],
  );
  const firstWeek = Math.min(...missions.filter((m) => m.type === "weekly").map((m) => m.index));
  const firstDay = Math.min(...missions.filter((m) => m.type === "daily").map((m) => m.index));
  const rcOf = (m: MissionDef) => (rcTable ? rcTable[m.type][m.difficulty] : null);

  if (!pass) return <p className="text-sm text-slate-500">No pass boards.</p>;

  const sum = (type: MissionDef["type"], f: (m: MissionDef) => number) =>
    missions.filter((m) => m.type === type).reduce((n, m) => n + f(m), 0);
  const dxp = sum("daily", (m) => m.bpxp);
  const wxp = sum("weekly", (m) => m.bpxp);
  const drc = rcTable ? sum("daily", (m) => rcOf(m) ?? 0) : null;
  const wrc = rcTable ? sum("weekly", (m) => rcOf(m) ?? 0) : null;

  const rows = missions.filter(
    (m) => m.type === board && weekOf(m, firstWeek, firstDay) === week,
  );
  const setBpxp = (id: string, bpxp: number) =>
    onChange({
      passes: value.passes.map((p, i) =>
        i === passIdx
          ? { ...p, missions: p.missions.map((m) => (m.id === id ? { ...m, bpxp } : m)) }
          : p,
      ),
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3 items-center">
        {/* QA-010: same pass picker as the Battle Pass editor; a pass short on BPXP keeps its red warning. */}
        <PassPicker
          options={value.passes.map((p) => {
            const low = short.find((s) => s.id === p.pass_id);
            return {
              id: p.pass_id,
              name: p.name,
              month: p.month,
              warn: low
                ? `Short on BPXP: ${low.bpxp.toLocaleString()} of ${LAST_TIER_BPXP.toLocaleString()}`
                : undefined,
            };
          })}
          value={pass.pass_id}
          onChange={(id) => {
            setPassIdx(Math.max(0, value.passes.findIndex((p) => p.pass_id === id)));
            setWeek(1);
          }}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <Paper className="p-3 min-w-56">
          <p className="text-sm text-slate-500">Daily BPXP</p>
          <p className="text-xl font-semibold">{dxp.toLocaleString()}</p>
          <p className="text-sm text-slate-500">56 missions · {drc?.toLocaleString() ?? "—"} RC</p>
        </Paper>
        <Paper className="p-3 min-w-56">
          <p className="text-sm text-slate-500">Weekly BPXP</p>
          <p className="text-xl font-semibold">{wxp.toLocaleString()}</p>
          <p className="text-sm text-slate-500">24 missions · {wrc?.toLocaleString() ?? "—"} RC</p>
        </Paper>
        <Paper className="p-3 min-w-56">
          <p className="text-sm text-slate-500">Pass needs</p>
          <p className="text-xl font-semibold">{LAST_TIER_BPXP.toLocaleString()}</p>
          <p className="text-sm text-slate-500">30 tiers × 170 BPXP</p>
        </Paper>
      </div>
      {short.length > 0 && (
        <Alert severity="error">
          {short
            .map((s) => `${s.name}: ${s.bpxp.toLocaleString()} BPXP`)
            .join(" · ")}{" "}
          {short.length === 1 ? "is" : "are"} below the {LAST_TIER_BPXP.toLocaleString()} tier 30 needs. The game
          refuses the whole setting until every pass reaches it.
        </Alert>
      )}
      {drc !== null && wrc !== null && drc + wrc !== PASS_RC && (
        <Alert severity="warning">
          RC per pass is {(drc + wrc).toLocaleString()}; the GDD budget is {PASS_RC.toLocaleString()}.
        </Alert>
      )}

      <div className="flex flex-wrap gap-3 items-center">
        <ButtonGroup size="small">
          {(["daily", "weekly"] as const).map((b) => (
            <Button key={b} variant={b === board ? "contained" : "outlined"} onClick={() => setBoard(b)}>
              {b === "daily" ? "Daily" : "Weekly"}
            </Button>
          ))}
        </ButtonGroup>
        <ButtonGroup size="small">
          {[1, 2, 3, 4].map((w) => (
            <Button key={w} variant={w === week ? "contained" : "outlined"} onClick={() => setWeek(w)}>
              Week {w}
            </Button>
          ))}
        </ButtonGroup>
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm" aria-label="Mission board">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">ID</th>
              <th className="py-1 pr-4">Task</th>
              <th className="py-1 pr-4">Mode</th>
              <th className="py-1 pr-4">Mission text</th>
              <th className="py-1 pr-4">Difficulty</th>
              <th className="py-1 pr-4">BPXP</th>
              <th className="py-1">RC</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className="border-t border-slate-100">
                <td className="py-2 pr-4 font-semibold whitespace-nowrap">{m.id}</td>
                <td className="py-2 pr-4 whitespace-nowrap">{TASK[m.task_type]}</td>
                <td className="py-2 pr-4 whitespace-nowrap">{MODE[m.mode]}</td>
                <td className="py-2 pr-4">{m.text.en} · <span className="text-slate-500">{MATCH[m.match_type]}</span></td>
                <td className="py-2 pr-4">{DIFF[m.difficulty]}</td>
                <td className="py-2 pr-4">
                  <NumberField label={`${m.id} BPXP`} min={0} max={100000} value={m.bpxp}
                    disabled={disabled} width={110} helper=" "
                    onChange={(next) => setBpxp(m.id, next ?? 0)} />
                </td>
                <td className="py-2">{rcOf(m) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-slate-500">
        Daily: days 1–2 Easy · 3–5 Medium · 6–7 Hard. Weekly: SR3/SR4 Easy · SR1/SR2 Medium ·
        SR5/SR6 Hard. Mission days and weeks run on the server clock (Asia/Riyadh). Days 29–31 repeat
        the week-4 board. BPXP rises with difficulty and week by week; DriftGame refuses a board
        that breaks the rules.
      </p>
      <div className="text-sm flex flex-col gap-1">
        <p className="font-semibold">Task rules</p>
        <span>SR1 Play Time: match time, match start → match end, elimination or win · lobby and waiting not counted</span>
        <span>SR5 Match Result: Drift Duel wins · Elimination finish top 2</span>
        <span>SR6 Win Streak: Drift Duel only · a draw keeps it</span>
        <span>Starts with the pass · every player from the first session</span>
      </div>
    </div>
  );
};

export default MissionBoardsForm;
