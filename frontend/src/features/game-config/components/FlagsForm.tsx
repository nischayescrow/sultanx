import { useState } from "react";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { MdDelete } from "react-icons/md";
import type { FlagsConfig } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";

const FLAG_NAME = /^[a-z][a-z0-9_]{0,63}$/;

/** Client feature flags: snake_case name → on/off. */
const FlagsForm = ({ value, onChange, disabled }: ConfigFormProps<FlagsConfig>) => {
  const [name, setName] = useState("");
  const names = Object.keys(value).sort();
  const nextName = name.trim();
  const valid = FLAG_NAME.test(nextName) && !(nextName in value);

  return (
    <div className="flex flex-col gap-3">
      {names.length === 0 && <p className="text-sm text-slate-500">No flags yet.</p>}
      <ul className="flex flex-col divide-y divide-slate-100">
        {names.map((flag) => (
          <li key={flag} className="flex items-center justify-between py-1">
            <span className="font-mono text-sm">{flag}</span>
            <span className="flex items-center">
              <Switch
                checked={value[flag]}
                disabled={disabled}
                onChange={(event) => onChange({ ...value, [flag]: event.target.checked })}
              />
              {!disabled && (
                <IconButton
                  size="small"
                  aria-label={`Remove ${flag}`}
                  onClick={() => {
                    const next = { ...value };
                    delete next[flag];
                    onChange(next);
                  }}
                >
                  <MdDelete />
                </IconButton>
              )}
            </span>
          </li>
        ))}
      </ul>
      {!disabled && (
        <div className="flex gap-2 items-start">
          <TextField
            size="small"
            label="New flag"
            placeholder="new_store_ui"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={!!name && !valid}
            helperText={name && !valid ? "snake_case, not already used" : " "}
          />
          <Button
            variant="outlined"
            disabled={!valid}
            onClick={() => {
              onChange({ ...value, [nextName]: false });
              setName("");
            }}
          >
            Add
          </Button>
        </div>
      )}
    </div>
  );
};

export default FlagsForm;
