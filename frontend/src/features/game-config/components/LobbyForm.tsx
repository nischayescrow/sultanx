import { ROLE_LABEL } from "../../../lib/access/role-labels";
import { useState } from "react";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import type { LobbyConfig, LobbyModes, LocalizedText } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import type { ConfigCheck, ReviewInfo } from "./ReviewPanels";
import { NumberField, Toggle } from "./fields";
import { readRiyadhBox, toRiyadhInput } from "../datetime";
import ArabicField from "./ArabicField";
import ModeOffDialog from "./ModeOffDialog";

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

/** Board copy for ADM-03a / 03b / 05 (Admin canvas config master). Phase 1 is English only. */
export const LOBBY_COPY = {
  modesTitle: "Modes",
  modesIntro:
    "Turn modes on or off and tune operational settings live. Scoring, EXP, reward rates and player counts are design changes made in the GDD.",
  boundary:
    "Changes reach players at the next natural boundary (Mode Select or the next queue) and never interrupt a match.",
  footnote:
    "Training: on/off only. Royal Chase, Dune Hill Climb Mini and Long are post-launch: built behind Lobby Config and off until they go live. The queue never times out; after the bot-fill wait a bot takes the empty slot.",
  offDefault: "Temporarily Unavailable",
  offMessage: "Message when the mode is off",
  offShown: "Shown on the Mode Select tile with 'Temporarily Unavailable'.",
  // ADM-03c (BF68 item 9): always shown under the message; the limit stays 200 (Lobby Config #3).
  offLimit:
    "Up to 200 characters. For Training: about 40 characters show on the button (about 20 when a timer is set); the rest ends with …",
  showLocked: "Show 'Temporarily Unavailable'",
  hideTile: "Hide the tile",
  notEditable:
    "Not editable here: scoring, EXP, base RC, LXP and RXP rates, and the player count. Those change in the GDD.",
} as const;

/** The board's "Review change" lines for the lobby key (ADM-03b). */
export const LOBBY_REVIEW: ReviewInfo = {
  applies: "Next queue · no match interrupted",
  approval: `One admin, no second approval · turning a ranked switch on needs ${ROLE_LABEL.lead} approval`,
};

/**
 * Shortest Drift Club room (minutes). The game takes no new Captains in the
 * last 5 min and no challenge in the last 3 min (Drift Club #61–62), so a
 * shorter room is dead on arrival. DriftGame itself still accepts 1.
 */
const CLUB_ROOM_MIN = 6;

/** ISO instant <-> the Riyadh `datetime-local` value (minutes). BF68: was UTC; the saved instant is unchanged. */
const toInput = (iso?: string | null) => (iso ? toRiyadhInput(iso) : "");
/** null = emptied; undefined = a value Date can't hold (edit ignored). See readRiyadhBox. */
const fromInput = readRiyadhBox;

/** Same rule as DriftGame's mode gate: open when any room kind is on. */
const isOn = (mode: AnyMode) =>
  "enabled" in mode ? !!mode.enabled : !!mode.auto_enabled || !!mode.custom_enabled;

/** "Checks" of ADM-03 worked out from the edited value. */
export const lobbyChecks = (value: LobbyConfig): ConfigCheck[] => {
  const modes = MODES.map(({ key, name, launch }) => ({ name, launch, mode: value.modes[key] as AnyMode }));
  const waits = modes.filter((m) => m.mode.bot_fill_wait_s !== undefined);
  const badWait = waits.filter((m) => m.mode.bot_fill_wait_s! < 0 || m.mode.bot_fill_wait_s! > 300);
  const early = modes.filter((m) => !m.launch && isOn(m.mode));
  const capBelow = modes.filter(
    (m) => m.mode.mmr_band != null && m.mode.mmr_band_cap != null && m.mode.mmr_band_cap < m.mode.mmr_band,
  );
  return [
    {
      ok: badWait.length === 0,
      text: "Bot-fill wait is 0–300 s on every queued mode (default 30 s)",
      detail: badWait.length ? badWait.map((m) => m.name).join(", ") : undefined,
    },
    {
      ok: capBelow.length === 0,
      text: "MMR widening cap is not below the band width",
      detail: capBelow.length ? capBelow.map((m) => m.name).join(", ") : undefined,
    },
    {
      ok: early.length === 0,
      text: "Post-launch modes stay off until they go live",
      detail: early.length ? `On now: ${early.map((m) => m.name).join(", ")}` : undefined,
    },
    { ok: null, text: "The queue never times out; a bot takes the empty slot after the wait" },
  ];
};

/** "Checks" of ADM-05 Rooms. */
export const clubRoomsChecks = (value: LobbyConfig): ConfigCheck[] => {
  const club = value.modes.drift_club as AnyMode;
  return [
    {
      ok: value.club.room_size >= 1 && value.club.room_size <= 8,
      text: "Max players per room is 1–8 (default 8)",
    },
    {
      ok: (value.club.room_min ?? 60) >= CLUB_ROOM_MIN,
      text: `Room length is at least ${CLUB_ROOM_MIN} min (no new Captains in the last 5 min, no challenge in the last 3)`,
    },
    { ok: value.club.challenge_s >= 10, text: "Challenge length is at least 10 s (default 60)" },
    {
      ok: null,
      text: isOn(club)
        ? "Drift Club is open"
        : "Drift Club is off: Mode Select shows the off state",
    },
  ];
};

const onOff = (flag: boolean | undefined) => (flag === undefined ? "—" : flag ? "On" : "Off");

/** Ranked column of the board: Never / Ranked / After activation. */
const rankedText = (key: ModeKey, mode: AnyMode) => {
  if (key === "drift_duel" || key === "elimination") return "Ranked";
  if ("ranked_enabled" in mode) return mode.ranked_enabled ? "Ranked" : "After activation";
  return "Never";
};

type SetMode = (key: ModeKey, patch: Partial<AnyMode>) => void;

const makeModeSetter =
  ({ value, onChange }: Pick<ConfigFormProps<LobbyConfig>, "value" | "onChange">): SetMode =>
  (key, patch) => {
    const mode = { ...value.modes[key], ...patch } as AnyMode;
    // The timer only shows on a locked tile: drop it once the mode is hidden
    // or on, so an old date can't come back when the mode is locked again.
    if (mode.opens_at && (mode.when_off !== "locked" || isOn(mode))) mode.opens_at = null;
    onChange({ ...value, modes: { ...value.modes, [key]: mode } });
  };

/**
 * One mode's edit fields (ADM-03b): availability, the message shown when the
 * mode is off, matchmaking. A switched-off mode is hidden or shown locked
 * with the admin message and an optional 'Will open by' timer (LC-R3,
 * display only: the mode opens when switched on). Turning a ranked switch on
 * needs LEAD approval. Scoring, rewards and player counts are not here (R2).
 */
const ModeFields = ({
  modeKey,
  mode,
  setMode,
  disabled,
  clubLabels,
}: {
  modeKey: ModeKey;
  mode: AnyMode;
  setMode: SetMode;
  disabled: boolean;
  /** Drift Club tab names its two switches "Public (Auto) rooms" / "Custom room creation". */
  clubLabels?: boolean;
}) => {
  const has = (field: keyof AnyMode) => field in mode;
  const on = isOn(mode);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="font-semibold text-sm">Availability</p>
        <div className="flex flex-wrap gap-x-4">
          {has("enabled") && (
            <Toggle label="Mode on" checked={!!mode.enabled} disabled={disabled}
              onChange={(next) => setMode(modeKey, { enabled: next })} />
          )}
          {has("auto_enabled") && (
            <Toggle label={clubLabels ? "Public (Auto) rooms" : "Auto matchmaking"}
              checked={!!mode.auto_enabled} disabled={disabled}
              onChange={(next) => setMode(modeKey, { auto_enabled: next })} />
          )}
          {has("custom_enabled") && (
            <Toggle label={clubLabels ? "Custom room creation" : "Custom rooms"}
              checked={!!mode.custom_enabled} disabled={disabled}
              onChange={(next) => setMode(modeKey, { custom_enabled: next })} />
          )}
          {has("ranked_enabled") && (
            <Toggle label="Ranked (LEAD approves)" checked={!!mode.ranked_enabled}
              disabled={disabled}
              onChange={(next) => setMode(modeKey, { ranked_enabled: next })} />
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-start">
        <TextField select size="small" label="When off" value={mode.when_off}
          disabled={disabled} sx={{ width: 260 }}
          onChange={(event) =>
            setMode(modeKey, { when_off: event.target.value as AnyMode["when_off"] })}>
          <MenuItem value="locked">{LOBBY_COPY.showLocked}</MenuItem>
          <MenuItem value="hidden">{LOBBY_COPY.hideTile}</MenuItem>
        </TextField>
        {mode.when_off === "locked" && !on && (
          <TextField size="small" type="datetime-local" label="Will open by (Riyadh)"
            value={toInput(mode.opens_at)} disabled={disabled} sx={{ width: 230 }}
            helperText="Optional timer on the locked tile"
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(event) => {
              const at = fromInput(event.target.value);
              if (at !== undefined) setMode(modeKey, { opens_at: at });
            }} />
        )}
      </div>

      <div className="flex flex-col gap-2">
        <TextField size="small" label={LOBBY_COPY.offMessage} value={mode.message?.en ?? ""}
          disabled={disabled} placeholder={LOBBY_COPY.offDefault}
          helperText={
            <>
              {LOBBY_COPY.offShown}
              <br />
              {LOBBY_COPY.offLimit}
            </>
          }
          slotProps={{ htmlInput: { maxLength: 200 }, inputLabel: { shrink: true } }}
          onChange={(event) => {
            const en = event.target.value;
            // Empty English text = the default message; no Arabic without English.
            setMode(modeKey, { message: en ? { en, ar: mode.message?.ar ?? null } : null });
          }} />
        <ArabicField label="Message" value={mode.message?.ar ?? null}
          english={mode.message?.en ?? LOBBY_COPY.offDefault}
          disabled={disabled} maxLength={200}
          onChange={(ar) =>
            setMode(modeKey, { message: { en: mode.message?.en || LOBBY_COPY.offDefault, ar } })} />
      </div>

      {(has("bot_fill_wait_s") || has("mmr_band") || has("new_player_pool_matches")) && (
        <div>
          <p className="font-semibold text-sm mb-3">Matchmaking</p>
          <div className="flex flex-wrap gap-3">
            {has("bot_fill_wait_s") && (
              <NumberField label="Bot-fill wait (s)" min={0} max={300}
                value={mode.bot_fill_wait_s ?? 30} disabled={disabled}
                helper="Default 30. The queue never times out."
                onChange={(next) => setMode(modeKey, { bot_fill_wait_s: next ?? 30 })} />
            )}
            {has("mmr_band") && (
              <NumberField label="MMR band width" nullable min={0} max={10000}
                value={mode.mmr_band ?? null} disabled={disabled}
                helper="No default or unit in the GDD."
                onChange={(next) => setMode(modeKey, { mmr_band: next })} />
            )}
            {has("mmr_band") && (
              // BF26 EX-005 (Maulik §89 #2): control arm A = ±100, +25 / 30 s, cap ±400.
              // EX-005 arm values override these during the test (23–31 Jan).
              <>
                <NumberField label="MMR band widening" nullable min={0} max={10000}
                  value={mode.mmr_band_widen ?? null} disabled={disabled}
                  helper="+MMR per step (default 25; empty = no widening)"
                  onChange={(next) => setMode(modeKey, { mmr_band_widen: next })} />
                <NumberField label="Widen every (s)" min={1} max={600}
                  value={mode.mmr_band_widen_every_s ?? 30} disabled={disabled}
                  helper="Seconds per widening step (default 30)"
                  onChange={(next) => setMode(modeKey, { mmr_band_widen_every_s: next ?? 30 })} />
                <NumberField label="MMR band cap" nullable min={0} max={10000}
                  value={mode.mmr_band_cap ?? null} disabled={disabled}
                  helper="Widening stops here (default 400; empty = no cap)"
                  onChange={(next) => setMode(modeKey, { mmr_band_cap: next })} />
              </>
            )}
            {has("new_player_pool_matches") && (
              <NumberField label="New-player pool (matches)" min={0} max={1000}
                value={mode.new_player_pool_matches ?? 10} disabled={disabled}
                helper="Default 10: first ranked Auto matches against other new players."
                onChange={(next) => setMode(modeKey, { new_player_pool_matches: next ?? 0 })} />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * ADM-03a Modes table + ADM-03b edit panel (Lobby_Config Rules, Per-Mode
 * Settings). Row actions: Edit opens the panel under the table, Settings
 * (Drift Club) opens the Drift Club tab. Turn off (Elimination) is a live
 * switch (row 41, Ashish FINAL): after the ADM-03c impact preview
 * (ModeOffDialog, live counts from the game) both room switches go off at once,
 * one admin, no second approval, optional reason, audit row. The row then
 * shows Off with Turn on, which is also immediate.
 */
const LobbyForm = ({
  value,
  onChange,
  disabled,
  onOpenClub,
  liveSwitch,
  live,
}: ConfigFormProps<LobbyConfig> & { onOpenClub?: () => void }) => {
  // Turn off / Turn on act on the live payload, so their state is what players have now,
  // not unsaved edits on this page (which would make the switch a no-op live version).
  const liveOn = (key: ModeKey) => {
    const mode = (liveSwitch && live ? live : value).modes[key] as AnyMode | undefined;
    return mode ? isOn(mode) : false;
  };
  const [selected, setSelected] = useState<ModeKey | null>("drift_duel");
  const [turningOff, setTurningOff] = useState<ModeKey | null>(null);
  const [turningOn, setTurningOn] = useState<ModeKey | null>(null);
  const [onReason, setOnReason] = useState("");
  const [switching, setSwitching] = useState(false);
  /** Row 41: a live switch of one mode's room switches (falls back to a staged edit without one). */
  const switchMode = async (key: ModeKey, patch: Partial<AnyMode>, reason: string) => {
    if (!liveSwitch) {
      setMode(key, patch);
      return true;
    }
    setSwitching(true);
    const ok = await liveSwitch(
      (payload) => ({ ...payload, modes: { ...payload.modes, [key]: { ...payload.modes[key], ...patch } } }),
      reason,
    );
    setSwitching(false);
    return ok;
  };
  const onMode = MODES.find((m) => m.key === turningOn) ?? null;
  const setMode = makeModeSetter({ value, onChange });
  const picked = MODES.find((m) => m.key === selected) ?? null;
  const offMode = MODES.find((m) => m.key === turningOff) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-lg font-semibold">{LOBBY_COPY.modesTitle}</p>
        <p className="text-sm text-slate-600">{LOBBY_COPY.modesIntro}</p>
        <p className="text-sm text-slate-600">{LOBBY_COPY.boundary}</p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm" aria-label="Modes">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-3">Mode</th>
              <th className="py-1 pr-3">Status</th>
              <th className="py-1 pr-3">Auto</th>
              <th className="py-1 pr-3">Custom</th>
              <th className="py-1 pr-3">Bot-fill wait</th>
              <th className="py-1 pr-3">MMR band</th>
              <th className="py-1 pr-3">New-player pool</th>
              <th className="py-1 pr-3">Ranked</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {MODES.map(({ key, name, launch }) => {
              const mode = value.modes[key] as AnyMode;
              const on = isOn(mode);
              const queued = "bot_fill_wait_s" in mode;
              return (
                <tr key={key} className={`border-t border-slate-100 ${key === selected ? "bg-amber-50" : ""}`}>
                  <td className="py-2 pr-3 font-semibold">{name}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <Chip size="small" variant={launch ? "filled" : "outlined"}
                      color={launch && on ? "success" : "default"}
                      label={launch ? (on ? "Live" : "Off") : "Post-launch"} />
                  </td>
                  <td className="py-2 pr-3">{"enabled" in mode ? "—" : onOff(mode.auto_enabled)}</td>
                  <td className="py-2 pr-3">{"enabled" in mode ? "—" : onOff(mode.custom_enabled)}</td>
                  <td className="py-2 pr-3">{queued ? `${mode.bot_fill_wait_s} s` : "—"}</td>
                  <td className="py-2 pr-3">
                    {"mmr_band" in mode ? (mode.mmr_band == null ? "Not set" : mode.mmr_band) : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    {"new_player_pool_matches" in mode ? `${mode.new_player_pool_matches} matches` : "—"}
                  </td>
                  <td className="py-2 pr-3">{rankedText(key, mode)}</td>
                  <td className="py-2 whitespace-nowrap text-right">
                    {key === "drift_club" ? (
                      <Button size="small" onClick={onOpenClub} disabled={!onOpenClub}>Settings</Button>
                    ) : (
                      <Button size="small" onClick={() => setSelected(key)}>Edit</Button>
                    )}
                    {key === "elimination" && !disabled && liveOn(key) && (
                      <Button size="small" color="error"
                        onClick={() => setTurningOff(key)}>
                        Turn off
                      </Button>
                    )}
                    {key === "elimination" && !disabled && !liveOn(key) && (
                      <Button size="small" color="success"
                        onClick={() => {
                          setOnReason("");
                          setTurningOn(key);
                        }}>
                        Turn on
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">{LOBBY_COPY.footnote}</p>

      {offMode && (
        <ModeOffDialog
          open
          modeKey={offMode.key}
          name={offMode.name}
          whenOff={(value.modes[offMode.key] as AnyMode).when_off}
          message={(value.modes[offMode.key] as AnyMode).message}
          opensAt={(value.modes[offMode.key] as AnyMode).opens_at}
          busy={switching}
          onCancel={() => setTurningOff(null)}
          onConfirm={async (whenOff, reason) => {
            const ok = await switchMode(offMode.key,
              { auto_enabled: false, custom_enabled: false, when_off: whenOff }, reason);
            if (ok) setTurningOff(null);
          }}
        />
      )}

      {onMode && (
        <Dialog open onClose={() => setTurningOn(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Turn on {onMode.name}</DialogTitle>
          <DialogContent className="flex flex-col gap-3">
            <p className="text-sm text-slate-600">
              Auto matchmaking and Custom rooms open at once, with no app update. Live switch: one admin,
              no second approval. Logged in the audit log.
            </p>
            <TextField size="small" label="Reason (optional, recommended)" value={onReason}
              inputProps={{ maxLength: 500 }} onChange={(e) => setOnReason(e.target.value)} />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setTurningOn(null)} disabled={switching}>Cancel</Button>
            <Button variant="contained" color="success" disabled={switching}
              onClick={async () => {
                const ok = await switchMode(onMode.key,
                  { auto_enabled: true, custom_enabled: true, opens_at: null }, onReason.trim());
                if (ok) setTurningOn(null);
              }}>
              Turn on {onMode.name}
            </Button>
          </DialogActions>
        </Dialog>
      )}

      {picked && picked.key !== "drift_club" && (
        <Paper variant="outlined" className="p-3 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">Edit · {picked.name}</p>
            <Button size="small" onClick={() => setSelected(null)}>Back to modes</Button>
          </div>
          <ModeFields modeKey={picked.key} mode={value.modes[picked.key] as AnyMode}
            setMode={setMode} disabled={disabled} />
          <p className="text-xs text-slate-500">{LOBBY_COPY.notEditable}</p>
        </Paper>
      )}
    </div>
  );
};

/**
 * ADM-05 Rooms (Drift Club tab): Public (Auto) rooms, Custom room creation,
 * the room fields and the Drift Club off message. Same `lobby` key as the
 * Modes tab.
 */
export const ClubRoomsForm = ({ value, onChange, disabled }: ConfigFormProps<LobbyConfig>) => {
  const setMode = makeModeSetter({ value, onChange });
  const setClub = (patch: Partial<LobbyConfig["club"]>) =>
    onChange({ ...value, club: { ...value.club, ...patch } });

  return (
    <Paper variant="outlined" className="p-3 flex flex-col gap-3">
      <p className="font-semibold">Rooms</p>
      <ModeFields modeKey="drift_club" mode={value.modes.drift_club as AnyMode}
        setMode={setMode} disabled={disabled} clubLabels />
      <div className="flex flex-wrap gap-3">
        <NumberField label="Max players per room" min={1} max={8} value={value.club.room_size}
          disabled={disabled} helper="Default 8"
          onChange={(next) => setClub({ room_size: next ?? 8 })} />
        <NumberField label="Challenge length (s)" min={10} max={600} value={value.club.challenge_s}
          disabled={disabled} helper="Default 60"
          onChange={(next) => setClub({ challenge_s: next ?? 60 })} />
        <NumberField label="Free roam between (s)" min={0} max={1800} value={value.club.roam_s}
          disabled={disabled} helper="Default 120"
          onChange={(next) => setClub({ roam_s: next ?? 120 })} />
        {/* Empty or below the floor settles to CLUB_ROOM_MIN on blur, so typing "10" isn't cut short. */}
        <NumberField label="Room length (min)" min={CLUB_ROOM_MIN} max={240} value={value.club.room_min ?? 60}
          disabled={disabled} width={260}
          helper={`Default 60 · ${CLUB_ROOM_MIN}–240 · Auto from creation, Custom from Start`}
          onChange={(next) => setClub({ room_min: next ?? CLUB_ROOM_MIN })}
          onBlur={() => {
            if ((value.club.room_min ?? 60) < CLUB_ROOM_MIN) setClub({ room_min: CLUB_ROOM_MIN });
          }} />
        <NumberField label="Max concurrent shards" nullable min={1} max={10000} value={value.club.max_shards}
          disabled={disabled} helper="No default in the GDD (empty = no limit)"
          onChange={(next) => setClub({ max_shards: next })} />
      </div>
    </Paper>
  );
};

export default LobbyForm;
