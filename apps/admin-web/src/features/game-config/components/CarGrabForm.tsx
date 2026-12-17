import { useEffect, useState } from "react";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import type { CarGrabConfig } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import type { ConfigCheck, ReviewInfo } from "./ReviewPanels";
import { NumberField, Toggle } from "./fields";
import ConvergenceTile from "./ConvergenceTile";
import { fromRiyadhInput, toRiyadhInput } from "../datetime";
import { fetchCatalog } from "../../item-catalog/services/item-catalog.service";

const CAR_ID = /^CAR-\d{3}$/;

/** Board copy for ADM-05 Car Grab (Admin canvas config master, `club` view). */
export const CAR_GRAB_COPY = {
  stackTitle: "Car stack",
  stackNote:
    "Ordered list of promoted cars (model + theme). Each Grab takes the next car, cycling. Public rooms only.",
  both: "Both default Off.",
} as const;

/** Review change lines of ADM-05 (same one-admin rule as the other lobby keys). */
export const CAR_GRAB_REVIEW: ReviewInfo = {
  applies: "Next queue · no match interrupted",
  approval: "One admin, no second approval",
};

/** "Checks" of ADM-05 Car Grab, worked out from the edited value. */
export const carGrabChecks = (value: CarGrabConfig): ConfigCheck[] => {
  const bad = value.car_stack.filter((id) => !CAR_ID.test(id));
  const dupes = value.car_stack.length - new Set(value.car_stack).size;
  return [
    { ok: value.car_stack.length > 0, text: "The car stack has at least one car" },
    {
      ok: bad.length === 0,
      text: "Every stack entry is a catalog car ID (CAR-###)",
      detail: bad.length ? bad.join(", ") : undefined,
    },
    {
      ok: value.grab_slot_frequency >= 3 && value.grab_slot_frequency <= 5,
      text: "Grab every Nth slot is 3–5 (default 4)",
    },
    {
      ok: value.min_room_players >= 1 && value.min_room_players <= 8,
      text: "Min room players is 1–8; below it the slot runs a normal challenge",
    },
    {
      // The game's club schema: gate 1–100, red flag 0–100 (decimals allowed).
      ok:
        (value.convergence_gate_pct ?? 50) >= 1 && (value.convergence_gate_pct ?? 50) <= 100 &&
        (value.convergence_red_flag_pct ?? 35) >= 0 && (value.convergence_red_flag_pct ?? 35) <= 100,
      text: "Convergence gate is 1–100 % and red flag 0–100 %",
    },
    {
      ok: (value.convergence_red_flag_pct ?? 35) < (value.convergence_gate_pct ?? 50),
      text: "Convergence red flag is below the gate (default 35 % / 50 %)",
    },
    {
      ok: !value.active_window || Date.parse(value.active_window.from) < Date.parse(value.active_window.to),
      text: "The active window starts before it ends",
    },
    dupes > 0
      ? { ok: null, text: `${dupes} car(s) appear more than once in the stack` }
      : { ok: null, text: "Public rooms only" },
  ];
};

type CatalogCar = { code: string; name: string; category: string | null };

/** Car Grab & Swap (Lobby_Config › Car Grab Config sheet). */
const CarGrabForm = ({ value, onChange, disabled }: ConfigFormProps<CarGrabConfig>) => {
  const [carId, setCarId] = useState("");
  const [cars, setCars] = useState<CatalogCar[] | null>(null);
  const set = (patch: Partial<CarGrabConfig>) => onChange({ ...value, ...patch });
  const [blank, setBlank] = useState<"gate" | "flag" | null>(null);
  const nextId = carId.trim().toUpperCase();
  const validId = CAR_ID.test(nextId);

  useEffect(() => {
    // Themed cars of the item catalog (CAR-###); car models (MDL-###) are not stack entries.
    fetchCatalog({ tab: "Cars", limit: 500 })
      .then((res) =>
        setCars(
          res.data.data
            .filter((row) => CAR_ID.test(row.code))
            .map((row) => ({ code: row.code, name: row.name, category: row.category })),
        ),
      )
      .catch(() => setCars([]));
  }, []);

  const byCode = new Map((cars ?? []).map((car) => [car.code, car]));
  const move = (from: number, to: number) => {
    const next = [...value.car_stack];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    set({ car_stack: next });
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-semibold">{CAR_GRAB_COPY.stackTitle}</p>
        <p className="text-sm text-slate-600 mb-2">{CAR_GRAB_COPY.stackNote}</p>
        {value.car_stack.length === 0 && <p className="text-sm text-slate-500 mb-2">No cars yet.</p>}
        <ol className="flex flex-col gap-1 mb-2">
          {value.car_stack.map((id, index) => {
            const car = byCode.get(id);
            return (
              <li key={`${id}-${index}`} className="flex items-center gap-2 text-sm border border-slate-200 rounded px-2 py-1">
                <span className="w-6 text-slate-500">{index + 1}</span>
                <span className="font-mono">{id}</span>
                <span className="flex-1">
                  {car
                    ? `${car.name}${car.category ? ` · ${car.category}` : ""}`
                    : cars === null
                      ? "…"
                      : "Not in the catalog"}
                </span>
                {!disabled && (
                  <>
                    <Button size="small" aria-label="Move up" disabled={index === 0}
                      onClick={() => move(index, index - 1)}>↑</Button>
                    <Button size="small" aria-label="Move down" disabled={index === value.car_stack.length - 1}
                      onClick={() => move(index, index + 1)}>↓</Button>
                    <Button size="small" color="error"
                      onClick={() => set({ car_stack: value.car_stack.filter((_, i) => i !== index) })}>
                      Remove
                    </Button>
                  </>
                )}
              </li>
            );
          })}
        </ol>
        {!disabled && (
          <div className="flex gap-2 items-start">
            <Autocomplete
              freeSolo
              size="small"
              sx={{ width: 360 }}
              options={(cars ?? []).map((car) => car.code)}
              getOptionLabel={(code) => {
                const car = byCode.get(code);
                return car ? `${code} · ${car.name}` : code;
              }}
              inputValue={carId}
              onInputChange={(_event, text) => setCarId(text)}
              renderInput={(params) => (
                <TextField {...params} label="Add car" placeholder="CAR-012"
                  error={!!carId && !validId}
                  helperText={carId && !validId ? "Pick a catalog car or type CAR-###" : " "} />
              )}
            />
            <Button
              variant="outlined"
              disabled={!validId}
              onClick={() => {
                set({ car_stack: [...value.car_stack, nextId] });
                setCarId("");
              }}
            >
              Add car
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <TextField
          select
          size="small"
          label="Grab every Nth slot"
          value={value.grab_slot_frequency}
          disabled={disabled}
          sx={{ width: 220 }}
          helperText="3–5 (default 4)"
          onChange={(event) => set({ grab_slot_frequency: Number(event.target.value) })}
        >
          {[3, 4, 5].map((n) => (
            <MenuItem key={n} value={n}>
              Every {n}th
            </MenuItem>
          ))}
        </TextField>
        <NumberField label="Announce lead (s)" min={0} max={300} value={value.announce_lead_s}
          disabled={disabled} onChange={(next) => set({ announce_lead_s: next ?? 30 })} />
        <NumberField label="Min room players" min={1} max={8} value={value.min_room_players}
          disabled={disabled} helper="Below it: normal challenge"
          onChange={(next) => set({ min_room_players: next ?? 4 })} />
      </div>

      <div className="flex flex-wrap gap-x-4">
        <Toggle label="Winner delay (10 s)" checked={value.winner_delay_enabled}
          disabled={disabled} onChange={(next) => set({ winner_delay_enabled: next })} />
        <Toggle label="Consolation reward" checked={value.consolation_reward_enabled}
          disabled={disabled} onChange={(next) => set({ consolation_reward_enabled: next })} />
      </div>
      <p className="text-xs text-slate-500 -mt-2">{CAR_GRAB_COPY.both}</p>

      <div className="flex flex-col gap-2">
        <Toggle
          label="Active window (tied to the Live Events calendar)"
          checked={!!value.active_window}
          disabled={disabled}
          onChange={(next) =>
            set({
              active_window: next
                ? {
                    from: new Date().toISOString(),
                    to: new Date(Date.now() + 7 * 86_400_000).toISOString(),
                  }
                : null,
            })
          }
        />
        {value.active_window && (
          <div className="flex flex-wrap gap-3">
            <TextField
              type="datetime-local"
              size="small"
              label="From (Riyadh)"
              disabled={disabled}
              value={toRiyadhInput(value.active_window.from)}
              slotProps={{ inputLabel: { shrink: true } }}
              onChange={(event) =>
                set({
                  active_window: { ...value.active_window!, from: fromRiyadhInput(event.target.value) },
                })
              }
            />
            <TextField
              type="datetime-local"
              size="small"
              label="To (Riyadh)"
              disabled={disabled}
              value={toRiyadhInput(value.active_window.to)}
              slotProps={{ inputLabel: { shrink: true } }}
              onChange={(event) =>
                set({
                  active_window: { ...value.active_window!, to: fromRiyadhInput(event.target.value) },
                })
              }
            />
          </div>
        )}
      </div>
      {/* BF34b #3 (fix 22): ADM-05 convergence KPI, warehouse read; row 15 thresholds in config. */}
      <div className="flex flex-wrap gap-3">
        {/* An empty box while retyping changes nothing (it used to send 0, which the game
            refuses for the gate); leaving it empty shows the stored value again. */}
        <NumberField label="Convergence gate (%)" min={1} max={100} nullable
          value={blank === "gate" ? null : (value.convergence_gate_pct ?? 50)}
          disabled={disabled} helper="1–100. Default 50 % (GDD)"
          onBlur={() => setBlank(null)}
          onChange={(next) => {
            setBlank(next === null ? "gate" : null);
            if (next !== null) set({ convergence_gate_pct: next });
          }} />
        <NumberField label="Convergence red flag (under %)" min={0} max={100} nullable
          value={blank === "flag" ? null : (value.convergence_red_flag_pct ?? 35)}
          disabled={disabled} helper="0–100. Default 35 %"
          onBlur={() => setBlank(null)}
          onChange={(next) => {
            setBlank(next === null ? "flag" : null);
            if (next !== null) set({ convergence_red_flag_pct: next });
          }} />
      </div>
      <ConvergenceTile />
    </div>
  );
};

export default CarGrabForm;
