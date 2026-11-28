import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import type { LobbyConfig, LobbyModes, LocalizedText } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField, Toggle } from "./fields";
import ArabicField from "./ArabicField";

type ModeKey = keyof LobbyModes;

/** Mode order and launch scope (Game_Modes_Structure KP1, R21–22). */
const MODES: { key: ModeKey; name: string; launch: boolean }[] = [
  { key: "training", name: "Training", launch: true },
  { key: "drift_club", name: "Drift Club", launch: true },
  { key: "drift_duel", name: "Drift Duel", launch: true },
  { key: "elimination", name: "Elimination", launch: true },
  { key: "royal_chase", name: "Royal Chase", launch: false },
  { key: "dhc_mini", name: "Dune Hill Climb Mini", launch: false },
  { key: "dhc_long", name: "Dune Hill Climb Long", launch: false },
];

type AnyMode = Partial<{
  enabled: boolean;
  auto_enabled: boolean;
  custom_enabled: boolean;
  ranked_enabled: boolean;
  bot_fill_wait_s: number;
  mmr_band: number | null;
  mmr_band_widen: number | null;
  mmr_band_widen_every_s: number;
  mmr_band_cap: number | null;
  new_player_pool_matches: number;
}> & { when_off: "hidden" | "locked"; message: LocalizedText | null; opens_at?: string | null };

/**
 * Shortest Drift Club room (minutes). The game takes no new Captains in the
 * last 5 min and no challenge in the last 3 min (Drift Club #61–62), so a
 * shorter room is dead on arrival. DriftGame itself still accepts 1.
 */
const CLUB_ROOM_MIN = 6;

/** ISO instant <-> the UTC `datetime-local` value (minutes). */
const toInput = (iso?: string | null) => (iso ? iso.slice(0, 16) : "");
/** undefined when Date can't hold the value (e.g. a 5-digit year), so the edit is ignored. */
const fromInput = (v: string) => {
  if (!v) return null;
  const at = new Date(`${v}:00Z`);
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
};

/** Same rule as DriftGame's mode gate: open when any room kind is on. */
const isOn = (mode: AnyMode) =>
  "enabled" in mode ? !!mode.enabled : !!mode.auto_enabled || !!mode.custom_enabled;

/**
 * ADM-03 Modes (Lobby_Config Rules, Per-Mode Settings): mode availability and
 * operational knobs, incl. the bot-fill wait per mode. The queue never times
 * out (LC-R1). A switched-off mode is hidden or shown locked with the admin
 * message and an optional 'Will open by' timer (LC-R3, display only: the mode
 * opens when switched on). Turning a ranked switch on needs LEAD approval. Scoring,
 * rewards and player counts are not here (R2).
 */
const LobbyForm = ({ value, onChange, disabled }: ConfigFormProps<LobbyConfig>) => {
  const setMode = (key: ModeKey, patch: Partial<AnyMode>) => {
    const mode = { ...value.modes[key], ...patch } as AnyMode;
    // The timer only shows on a locked tile: drop it once the mode is hidden
    // or on, so an old date can't come back when the mode is locked again.
    if (mode.opens_at && (mode.when_off !== "locked" || isOn(mode))) mode.opens_at = null;
    onChange({ ...value, modes: { ...value.modes, [key]: mode } });
  };

  const setClub = (patch: Partial<LobbyConfig["club"]>) =>
    onChange({ ...value, club: { ...value.club, ...patch } });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-2">
        {MODES.map(({ key, name, launch }) => {
          const mode = value.modes[key] as AnyMode;
          const has = (field: keyof AnyMode) => field in mode;
          const on = isOn(mode);
          return (
            <Paper key={key} variant="outlined" className="p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{name}</p>
                <div className="flex gap-1">
                  <Chip size="small" label={launch ? "Launch" : "Post-launch"} variant="outlined" />
                  <Chip size="small" color={on ? "success" : "default"} label={on ? "On" : "Off"} />
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4">
                {has("enabled") && (
                  <Toggle label="On" checked={!!mode.enabled} disabled={disabled}
                    onChange={(next) => setMode(key, { enabled: next })} />
                )}
                {has("auto_enabled") && (
                  <Toggle label="Auto rooms" checked={!!mode.auto_enabled} disabled={disabled}
                    onChange={(next) => setMode(key, { auto_enabled: next })} />
                )}
                {has("custom_enabled") && (
                  <Toggle label="Custom rooms" checked={!!mode.custom_enabled} disabled={disabled}
                    onChange={(next) => setMode(key, { custom_enabled: next })} />
                )}
                {has("ranked_enabled") && (
                  <Toggle label="Ranked (LEAD approves)" checked={!!mode.ranked_enabled}
                    disabled={disabled}
                    onChange={(next) => setMode(key, { ranked_enabled: next })} />
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                {has("bot_fill_wait_s") && (
                  <NumberField label="Bot-fill wait (s)" min={0} max={300}
                    value={mode.bot_fill_wait_s ?? 30} disabled={disabled}
                    helper="Auto queue wait before bots fill (default 30)"
                    onChange={(next) => setMode(key, { bot_fill_wait_s: next ?? 30 })} />
                )}
                {has("mmr_band") && (
                  <NumberField label="MMR band width" nullable min={0} max={10000}
                    value={mode.mmr_band ?? null} disabled={disabled}
                    onChange={(next) => setMode(key, { mmr_band: next })} />
                )}
                {has("mmr_band") && (
                  // BF26 EX-005 (Maulik §89 #2): control arm A = ±100, +25 / 30 s, cap ±400.
                  // The LiveOps lead checks these before 23 Jan.
                  <>
                    <NumberField label="MMR band widening" nullable min={0} max={10000}
                      value={mode.mmr_band_widen ?? null} disabled={disabled}
                      helper="+MMR per step (default 25; empty = no widening)"
                      onChange={(next) => setMode(key, { mmr_band_widen: next })} />
                    <NumberField label="Widen every (s)" min={1} max={600}
                      value={mode.mmr_band_widen_every_s ?? 30} disabled={disabled}
                      helper="Seconds per widening step (default 30)"
                      onChange={(next) => setMode(key, { mmr_band_widen_every_s: next ?? 30 })} />
                    <NumberField label="MMR band cap" nullable min={0} max={10000}
                      value={mode.mmr_band_cap ?? null} disabled={disabled}
                      helper="Widening stops here (default 400; empty = no cap)"
                      onChange={(next) => setMode(key, { mmr_band_cap: next })} />
                  </>
                )}
                {has("new_player_pool_matches") && (
                  <NumberField label="New-player pool (matches)" min={0} max={1000}
                    value={mode.new_player_pool_matches ?? 10} disabled={disabled}
                    onChange={(next) => setMode(key, { new_player_pool_matches: next ?? 0 })} />
                )}
              </div>
              <div className="flex flex-wrap gap-3 items-start">
                <TextField select size="small" label="When off" value={mode.when_off}
                  disabled={disabled} sx={{ width: 170 }}
                  onChange={(event) =>
                    setMode(key, { when_off: event.target.value as AnyMode["when_off"] })}>
                  <MenuItem value="locked">Show locked</MenuItem>
                  <MenuItem value="hidden">Hide</MenuItem>
                </TextField>
                <Toggle label="Message when off" checked={!!mode.message} disabled={disabled}
                  onChange={(next) =>
                    setMode(key, {
                      message: next ? { en: "Temporarily unavailable", ar: null } : null,
                    })} />
                {mode.when_off === "locked" && !on && (
                  <TextField size="small" type="datetime-local" label="Will open by (UTC)"
                    value={toInput(mode.opens_at)} disabled={disabled} sx={{ width: 230 }}
                    helperText="Optional timer on the locked tile"
                    slotProps={{ inputLabel: { shrink: true } }}
                    onChange={(event) => {
                      const at = fromInput(event.target.value);
                      if (at !== undefined) setMode(key, { opens_at: at });
                    }} />
                )}
              </div>
              {mode.message && (
                <div className="flex flex-col gap-2">
                  <TextField size="small" label="Message (English)" value={mode.message.en}
                    disabled={disabled} slotProps={{ htmlInput: { maxLength: 200 } }}
                    onChange={(event) =>
                      setMode(key, { message: { ...mode.message!, en: event.target.value } })} />
                  <ArabicField label="Message" value={mode.message.ar} english={mode.message.en}
                    disabled={disabled} maxLength={200}
                    onChange={(ar) => setMode(key, { message: { ...mode.message!, ar } })} />
                </div>
              )}
            </Paper>
          );
        })}
      </div>

      <Paper variant="outlined" className="p-3 flex flex-col gap-2">
        <p className="font-semibold">Drift Club rooms</p>
        <div className="flex flex-wrap gap-3">
          <NumberField label="Max players per room" min={1} max={8} value={value.club.room_size}
            disabled={disabled} onChange={(next) => setClub({ room_size: next ?? 8 })} />
          <NumberField label="Challenge length (s)" min={10} max={600} value={value.club.challenge_s}
            disabled={disabled} onChange={(next) => setClub({ challenge_s: next ?? 60 })} />
          <NumberField label="Free roam between (s)" min={0} max={1800} value={value.club.roam_s}
            disabled={disabled} onChange={(next) => setClub({ roam_s: next ?? 120 })} />
          {/* Empty or below the floor settles to CLUB_ROOM_MIN on blur, so typing "10" isn't cut short. */}
          <NumberField label="Room length (min)" min={CLUB_ROOM_MIN} max={240} value={value.club.room_min ?? 60}
            disabled={disabled} helper={`${CLUB_ROOM_MIN}–240 · Auto rooms from creation, Custom rooms from Start`}
            onChange={(next) => setClub({ room_min: next ?? CLUB_ROOM_MIN })}
            onBlur={() => {
              if ((value.club.room_min ?? 60) < CLUB_ROOM_MIN) setClub({ room_min: CLUB_ROOM_MIN });
            }} />
          <NumberField label="Max shards" nullable min={1} max={10000} value={value.club.max_shards}
            disabled={disabled} helper="Empty = no limit"
            onChange={(next) => setClub({ max_shards: next })} />
        </div>
      </Paper>

    </div>
  );
};

export default LobbyForm;
