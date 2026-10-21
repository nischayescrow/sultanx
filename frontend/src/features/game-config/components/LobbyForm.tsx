import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import type { LobbyConfig, LobbyModes, LocalizedText } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField, Toggle } from "./fields";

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
  queue_timeout_s: number | null;
  mmr_band: number | null;
  new_player_pool_matches: number;
}> & { when_off: "hidden" | "locked"; message: LocalizedText | null };

/**
 * Lobby Config (Lobby_Config Rules, Per-Mode Settings): mode availability and
 * operational knobs. Scoring, rewards and player counts are not here (R2).
 */
const LobbyForm = ({ value, onChange, disabled }: ConfigFormProps<LobbyConfig>) => {
  const setMode = (key: ModeKey, patch: Partial<AnyMode>) =>
    onChange({
      ...value,
      modes: { ...value.modes, [key]: { ...value.modes[key], ...patch } },
    });

  const setClub = (patch: Partial<LobbyConfig["club"]>) =>
    onChange({ ...value, club: { ...value.club, ...patch } });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-2">
        {MODES.map(({ key, name, launch }) => {
          const mode = value.modes[key] as AnyMode;
          const has = (field: keyof AnyMode) => field in mode;
          const on = has("enabled")
            ? !!mode.enabled
            : !!mode.auto_enabled || !!mode.custom_enabled;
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
                  <Toggle label="Ranked" checked={!!mode.ranked_enabled} disabled={disabled}
                    onChange={(next) => setMode(key, { ranked_enabled: next })} />
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                {has("queue_timeout_s") && (
                  <NumberField label="Queue timeout (s)" nullable min={5} max={600}
                    value={mode.queue_timeout_s ?? null} disabled={disabled}
                    helper="Empty = never times out"
                    onChange={(next) => setMode(key, { queue_timeout_s: next })} />
                )}
                {has("mmr_band") && (
                  <NumberField label="MMR band width" nullable min={0} max={10000}
                    value={mode.mmr_band ?? null} disabled={disabled}
                    onChange={(next) => setMode(key, { mmr_band: next })} />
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
                      message: next ? { en: "Temporarily unavailable", ar: "غير متاح مؤقتًا" } : null,
                    })} />
              </div>
              {mode.message && (
                <div className="flex flex-col gap-2">
                  <TextField size="small" label="Message (English)" value={mode.message.en}
                    disabled={disabled} slotProps={{ htmlInput: { maxLength: 200 } }}
                    onChange={(event) =>
                      setMode(key, { message: { ...mode.message!, en: event.target.value } })} />
                  <TextField size="small" label="Message (Arabic)" value={mode.message.ar}
                    disabled={disabled} slotProps={{ htmlInput: { maxLength: 200, dir: "rtl" } }}
                    onChange={(event) =>
                      setMode(key, { message: { ...mode.message!, ar: event.target.value } })} />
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
          <NumberField label="Max shards" nullable min={1} max={10000} value={value.club.max_shards}
            disabled={disabled} helper="Empty = no limit"
            onChange={(next) => setClub({ max_shards: next })} />
        </div>
      </Paper>

      <Paper variant="outlined" className="p-3 flex flex-col gap-2">
        <p className="font-semibold">Matchmaking</p>
        <NumberField label="Bot-fill wait (s)" min={0} max={300} value={value.bot_fill_wait_s}
          disabled={disabled} helper="Ranked queue wait before bots fill (default 30)"
          width={260} onChange={(next) => onChange({ ...value, bot_fill_wait_s: next ?? 30 })} />
      </Paper>
    </div>
  );
};

export default LobbyForm;
