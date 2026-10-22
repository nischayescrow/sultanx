import { useState } from "react";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import type { CarGrabConfig } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField, Toggle } from "./fields";
import { fromLocalInput, toLocalInput } from "../datetime";

const CAR_ID = /^CAR-\d{3}$/;

/** Car Grab & Swap (Lobby_Config › Car Grab Config sheet). */
const CarGrabForm = ({ value, onChange, disabled }: ConfigFormProps<CarGrabConfig>) => {
  const [carId, setCarId] = useState("");
  const set = (patch: Partial<CarGrabConfig>) => onChange({ ...value, ...patch });
  const nextId = carId.trim().toUpperCase();
  const validId = CAR_ID.test(nextId);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-semibold text-sm mb-1">Car stack (cycles in order)</p>
        <div className="flex flex-wrap gap-1 mb-2">
          {value.car_stack.length === 0 && (
            <span className="text-sm text-slate-500">No cars yet.</span>
          )}
          {value.car_stack.map((id, index) => (
            <Chip
              key={`${id}-${index}`}
              label={`${index + 1}. ${id}`}
              onDelete={
                disabled
                  ? undefined
                  : () => set({ car_stack: value.car_stack.filter((_, i) => i !== index) })
              }
            />
          ))}
        </div>
        {!disabled && (
          <div className="flex gap-2 items-start">
            <TextField
              size="small"
              label="Car ID"
              placeholder="CAR-012"
              value={carId}
              onChange={(event) => setCarId(event.target.value)}
              error={!!carId && !validId}
              helperText={carId && !validId ? "Use CAR-###" : " "}
            />
            <Button
              variant="outlined"
              disabled={!validId}
              onClick={() => {
                set({ car_stack: [...value.car_stack, nextId] });
                setCarId("");
              }}
            >
              Add
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <TextField
          select
          size="small"
          label="Grab every Nth challenge"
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
        <Toggle label="Previous winner starts 10 s late" checked={value.winner_delay_enabled}
          disabled={disabled} onChange={(next) => set({ winner_delay_enabled: next })} />
        <Toggle label="Consolation reward" checked={value.consolation_reward_enabled}
          disabled={disabled} onChange={(next) => set({ consolation_reward_enabled: next })} />
      </div>

      <div className="flex flex-col gap-2">
        <Toggle
          label="Only run inside a date window"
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
              label="From"
              disabled={disabled}
              value={toLocalInput(value.active_window.from)}
              slotProps={{ inputLabel: { shrink: true } }}
              onChange={(event) =>
                set({
                  active_window: { ...value.active_window!, from: fromLocalInput(event.target.value) },
                })
              }
            />
            <TextField
              type="datetime-local"
              size="small"
              label="To"
              disabled={disabled}
              value={toLocalInput(value.active_window.to)}
              slotProps={{ inputLabel: { shrink: true } }}
              onChange={(event) =>
                set({
                  active_window: { ...value.active_window!, to: fromLocalInput(event.target.value) },
                })
              }
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default CarGrabForm;
