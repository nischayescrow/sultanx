import { useState } from "react";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { MdArrowDownward, MdArrowUpward, MdDelete } from "react-icons/md";
import {
  UA_SOURCES,
  type AnalyticsAttributionConfig,
  type UaSource,
} from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";

/** Same rule as DriftGame's `analytics_attribution` schema. */
const UTM = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const MAX_EXACT = 500;
const MAX_PREFIXES = 50;

const SOURCE_LABEL: Record<UaSource, string> = {
  creator_x: "Creator X",
  meta: "Meta",
  organic: "Organic",
};

const SourceSelect = ({
  value,
  onChange,
  disabled,
}: {
  value: UaSource;
  onChange: (next: UaSource) => void;
  disabled?: boolean;
}) => (
  <TextField
    select
    size="small"
    label="ua_source"
    value={value}
    disabled={disabled}
    sx={{ width: 160 }}
    onChange={(event) => onChange(event.target.value as UaSource)}
  >
    {UA_SOURCES.map((s) => (
      <MenuItem key={s} value={s}>
        {SOURCE_LABEL[s]}
      </MenuItem>
    ))}
  </TextField>
);

/** A new `utm_source` value or prefix: trimmed, lower-case. */
const useTokenInput = () => {
  const [raw, setRaw] = useState("");
  const token = raw.trim().toLowerCase();
  const valid = UTM.test(token);
  return { raw, setRaw, token, valid };
};

/**
 * Install attribution (`analytics_attribution`, ADMIN only; Analytics › User
 * Properties `ua_source`, M25). The app sends the raw Play referrer
 * `utm_source` once per install; DriftGame maps it here: exact values first,
 * then prefixes in order; anything else is Organic. The mapped value is set
 * once per Captain, so a change here affects new installs only.
 */
const AnalyticsAttributionForm = ({
  value,
  onChange,
  disabled,
}: ConfigFormProps<AnalyticsAttributionConfig>) => {
  const exactIn = useTokenInput();
  const [exactSource, setExactSource] = useState<UaSource>("meta");
  const prefixIn = useTokenInput();
  const [prefixSource, setPrefixSource] = useState<UaSource>("creator_x");

  const exact = Object.entries(value.exact).sort(([a], [b]) => a.localeCompare(b));
  const exactFull = exact.length >= MAX_EXACT && !(exactIn.token in value.exact);
  const prefixTaken = value.prefixes.some((p) => p.prefix === prefixIn.token);

  const setExact = (next: Record<string, UaSource>) => onChange({ ...value, exact: next });
  const setPrefixes = (next: AnalyticsAttributionConfig["prefixes"]) =>
    onChange({ ...value, prefixes: next });
  const move = (index: number, by: -1 | 1) => {
    const next = [...value.prefixes];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setPrefixes(next);
  };

  const tokenHelper = (raw: string, valid: boolean) =>
    raw && !valid ? "Lower-case letters, digits, _ . - (max 64)" : " ";

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-slate-600">
        The value is matched lower-case and trimmed. A Captain's ua_source is stored once, from
        the first report, so changes here count for new installs only. Empty referrers are
        ignored; values not listed below become Organic.
      </p>

      <section className="flex flex-col gap-2">
        <div className="flex items-baseline gap-3">
          <p className="font-semibold">Exact values</p>
          <span className="text-sm text-slate-500">
            {exact.length} / {MAX_EXACT}
          </span>
        </div>
        {exact.length === 0 ? (
          <span className="text-sm text-slate-500">No exact values.</span>
        ) : (
          <table className="text-sm" aria-label="Exact utm_source values">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-6">utm_source</th>
                <th className="py-1 pr-6">ua_source</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {exact.map(([utm, source]) => (
                <tr key={utm}>
                  <td className="py-1 pr-6 font-mono break-all">{utm}</td>
                  <td className="py-1 pr-6">
                    <SourceSelect
                      value={source}
                      disabled={disabled}
                      onChange={(next) => setExact({ ...value.exact, [utm]: next })}
                    />
                  </td>
                  <td className="py-1">
                    {!disabled && (
                      <IconButton
                        aria-label={`Remove ${utm}`}
                        size="small"
                        onClick={() => {
                          const next = { ...value.exact };
                          delete next[utm];
                          setExact(next);
                        }}
                      >
                        <MdDelete />
                      </IconButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!disabled && (
          <div className="flex flex-wrap gap-2 items-start">
            <TextField
              size="small"
              label="utm_source"
              placeholder="facebook_ads"
              value={exactIn.raw}
              onChange={(event) => exactIn.setRaw(event.target.value)}
              error={!!exactIn.raw && !exactIn.valid}
              helperText={tokenHelper(exactIn.raw, exactIn.valid)}
            />
            <SourceSelect value={exactSource} onChange={setExactSource} />
            <Button
              variant="outlined"
              disabled={!exactIn.valid || exactFull}
              onClick={() => {
                setExact({ ...value.exact, [exactIn.token]: exactSource });
                exactIn.setRaw("");
              }}
            >
              {exactIn.token in value.exact ? "Update" : "Add"}
            </Button>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-baseline gap-3">
          <p className="font-semibold">Prefixes</p>
          <span className="text-sm text-slate-500">
            {value.prefixes.length} / {MAX_PREFIXES} · checked in this order, after the exact values
          </span>
        </div>
        {value.prefixes.length === 0 ? (
          <span className="text-sm text-slate-500">No prefixes.</span>
        ) : (
          <table className="text-sm" aria-label="utm_source prefixes">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-4">#</th>
                <th className="py-1 pr-6">Starts with</th>
                <th className="py-1 pr-6">ua_source</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {value.prefixes.map((p, index) => (
                <tr key={p.prefix}>
                  <td className="py-1 pr-4 text-slate-500">{index + 1}</td>
                  <td className="py-1 pr-6 font-mono break-all">{p.prefix}</td>
                  <td className="py-1 pr-6">
                    <SourceSelect
                      value={p.source}
                      disabled={disabled}
                      onChange={(next) =>
                        setPrefixes(
                          value.prefixes.map((q, i) => (i === index ? { ...q, source: next } : q)),
                        )
                      }
                    />
                  </td>
                  <td className="py-1 whitespace-nowrap">
                    {!disabled && (
                      <>
                        <IconButton
                          aria-label={`Move ${p.prefix} up`}
                          size="small"
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          <MdArrowUpward />
                        </IconButton>
                        <IconButton
                          aria-label={`Move ${p.prefix} down`}
                          size="small"
                          disabled={index === value.prefixes.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <MdArrowDownward />
                        </IconButton>
                        <IconButton
                          aria-label={`Remove ${p.prefix}`}
                          size="small"
                          onClick={() => setPrefixes(value.prefixes.filter((_, i) => i !== index))}
                        >
                          <MdDelete />
                        </IconButton>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!disabled && (
          <div className="flex flex-wrap gap-2 items-start">
            <TextField
              size="small"
              label="Starts with"
              placeholder="cx_"
              value={prefixIn.raw}
              onChange={(event) => prefixIn.setRaw(event.target.value)}
              error={(!!prefixIn.raw && !prefixIn.valid) || prefixTaken}
              helperText={prefixTaken ? "Already listed" : tokenHelper(prefixIn.raw, prefixIn.valid)}
            />
            <SourceSelect value={prefixSource} onChange={setPrefixSource} />
            <Button
              variant="outlined"
              disabled={!prefixIn.valid || prefixTaken || value.prefixes.length >= MAX_PREFIXES}
              onClick={() => {
                setPrefixes([...value.prefixes, { prefix: prefixIn.token, source: prefixSource }]);
                prefixIn.setRaw("");
              }}
            >
              Add
            </Button>
          </div>
        )}
      </section>
    </div>
  );
};

export default AnalyticsAttributionForm;
