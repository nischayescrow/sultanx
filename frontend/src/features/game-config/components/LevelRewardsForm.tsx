import { ROLE_LABEL } from "../../../lib/access/role-labels";
import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import TextField from "@mui/material/TextField";
import { Link } from "react-router-dom";
import { fetchGameConfigKey } from "../services/game-config.service";
import type {
  EconomyConfig,
  LevelRewardCategory,
  LevelRewardRow,
  LevelRewardsConfig,
} from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";

/** Chapters (GDD Level Rewards › Chapters). */
const SETS = ["Starter identity", "Personalisation", "Show-off", "Prestige", "Elite flex"];

/** GDD category names and item ID prefixes (Asset Catalog › Categories). */
const CATEGORY: Record<LevelRewardCategory, { label: string; prefix: string }> = {
  drift_trail: { label: "Drift Trail", prefix: "TRL" },
  decals: { label: "Decals", prefix: "DEC" },
  name_frame: { label: "Name Frame", prefix: "NFR" },
  car: { label: "Car (themed instance)", prefix: "CAR" },
  player_title: { label: "Player Title", prefix: "TTL" },
  number_plate_decoration: { label: "Number Plate Decoration", prefix: "PDC" },
  photo_frame: { label: "Photo Frame", prefix: "PFR" },
  exhaust_fx: { label: "Exhaust FX", prefix: "EXH" },
  rename_card: { label: "Rename Card ×1", prefix: "RNC" },
  photo: { label: "Photo (one preset)", prefix: "PHO" },
  engine_sound_pack: { label: "Engine Sound Pack", prefix: "ENG" },
  horn_sound: { label: "Horn Sound", prefix: "HRN" },
  sticker_animated: { label: "Sticker Animated", prefix: "STK" },
};

const RARITY_COLOR: Record<LevelRewardRow["rarity"], string> = {
  common: "#a8b0b8",
  uncommon: "#6ec864",
  rare: "#4696eb",
  epic: "#b06cec",
  legendary: "#f58c28",
  royal: "#fcd85c",
  utility: "#c8d0d8",
};

const cap = (s: unknown) => {
  const text = String(s ?? "");
  return text.charAt(0).toUpperCase() + text.slice(1);
};
/**
 * The row's category, or undefined when the game no longer has it: a pasted
 * older version can still name Post-Match Stamp, Character Emote or Companion
 * (cut by the GDD of 2026-11-16). The game rejects those on save.
 */
const categoryOf = (row: LevelRewardRow) =>
  Object.hasOwn(CATEGORY, row.category) ? CATEGORY[row.category] : undefined;
/** LXP to reach a level: N → N+1 costs 100 × N (Level Rewards R1). */
const cumulativeLxp = (level: number) => 50 * level * (level - 1);
const placeholderId = (row: LevelRewardRow) => {
  const category = categoryOf(row);
  return category
    ? `${category.prefix}-TBD-L${String(row.level).padStart(2, "0")}`
    : row.item_id;
};
/** Error text for an item ID, or null when it fits the level's category. */
const itemError = (row: LevelRewardRow) => {
  const category = categoryOf(row);
  if (!category) return "Fix the category under Edit as JSON";
  if (row.placeholder) return null;
  const prefix = category.prefix;
  return new RegExp(`^${prefix}-\\d{3}$`).test(row.item_id) ? null : `Use ${prefix}-###`;
};

type Check = { ok: boolean | null; text: string };

/**
 * ADM-49 Level rewards (`level_rewards` key; Design or Admin edit, Ashish
 * reviews). The item of each level is config; category, rarity, milestone,
 * the LXP curve and the level-up RC (ADM-42) are read-only.
 */
const LevelRewardsForm = ({ value, onChange, disabled }: ConfigFormProps<LevelRewardsConfig>) => {
  const [set, setSet] = useState(0);
  const [levelUpRc, setLevelUpRc] = useState<number | null>(null);

  useEffect(() => {
    fetchGameConfigKey<EconomyConfig>("economy")
      .then((res) => setLevelUpRc(res.data.data.active.payload.level_up_rc ?? null))
      .catch(() => setLevelUpRc(null));
  }, []);

  const setItem = (level: number, raw: string) =>
    onChange({
      ...value,
      levels: value.levels.map((row) => {
        if (row.level !== level) return row;
        const id = raw.trim().toUpperCase();
        // An empty box puts the level back on its TBD placeholder.
        if (!id || id === placeholderId(row)) {
          return { ...row, item_id: placeholderId(row), placeholder: true };
        }
        return { ...row, item_id: id, placeholder: false };
      }),
    });

  const rows = value.levels.filter((r) => r.set === set + 1);
  const real = value.levels.filter((r) => !r.placeholder);
  const dupes = new Set(
    real.filter((r, i) => real.findIndex((o) => o.item_id === r.item_id) !== i).map((r) => r.item_id),
  );
  const spacingOk = value.levels.every((r) =>
    value.levels.every(
      (o) => o.level <= r.level || o.category !== r.category || o.level - r.level >= 6,
    ),
  );
  const unknownCategories = value.levels.filter((r) => !categoryOf(r));
  const checks: Check[] = [
    {
      ok: value.levels.length === 50 && value.levels.every((r, i) => r.level === i + 1),
      text: "50 levels, one reward each",
    },
    {
      ok: unknownCategories.length === 0,
      text:
        unknownCategories.length === 0
          ? "Every level uses a category the game has"
          : `Category not in the game: ${unknownCategories
              .map((r) => `L${r.level} ${String(r.category)}`)
              .join(", ")}`,
    },
    {
      ok: value.levels.every((r) => !itemError(r)) && dupes.size === 0,
      text: "Item category and rarity match the level row",
    },
    { ok: spacingOk, text: "Same category never within 6 levels" },
    {
      ok: null,
      text: "Level items are not in the store or any Battle Pass (checked once the Store and Battle Pass editors exist)",
    },
    { ok: null, text: "Level-up RC is multiplied by the Prosperity Index" },
  ];
  const placeholders = value.levels.filter((r) => r.placeholder).length;

  return (
    <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
      <div className="flex flex-col gap-3 flex-1 min-w-0">
        <div className="flex items-baseline gap-3 flex-wrap">
          <p className="font-semibold">Levels</p>
          <span className="text-sm text-slate-500">
            LXP N → N+1 = 100 × N · Level 50 = 122,500 LXP
          </span>
        </div>
        {/* QA-015: the five sets stay in one row; it scrolls sideways if it does not fit. */}
        <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1" role="group" aria-label="Set">
          {SETS.map((name, i) => (
            <Button key={name} size="small" variant={i === set ? "contained" : "outlined"}
              style={{ flexShrink: 0, whiteSpace: "nowrap" }}
              aria-pressed={i === set} onClick={() => setSet(i)}>
              Set {i + 1} · L{i * 10 + 1}–{i * 10 + 10} · {name}
            </Button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="text-sm" aria-label="Level rewards">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-4">Level</th>
                <th className="py-1 pr-4 text-right">Cumulative LXP</th>
                <th className="py-1 pr-4">Category</th>
                <th className="py-1 pr-4">Rarity</th>
                <th className="py-1 pr-4">Item</th>
                <th className="py-1">Milestone</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const category = categoryOf(row);
                const error =
                  itemError(row) ?? (dupes.has(row.item_id) ? "Already used by another level" : null);
                return (
                  <tr key={row.level} className="border-t border-slate-100 align-top">
                    <td className="py-2 pr-4 font-semibold">{row.level}</td>
                    <td className="py-2 pr-4 text-right text-slate-500 whitespace-nowrap">
                      {cumulativeLxp(row.level).toLocaleString("en-US")}
                    </td>
                    <td className="py-2 pr-4">
                      {category ? (
                        category.label
                      ) : (
                        <span className="text-red-700">Not in the game: {String(row.category)}</span>
                      )}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap" style={{ color: RARITY_COLOR[row.rarity] }}>
                      {cap(row.rarity)}
                    </td>
                    <td className="py-2 pr-4">
                      <div className="flex items-center gap-2">
                        <TextField size="small" label={`L${row.level} item`}
                          value={row.placeholder ? "" : row.item_id}
                          placeholder={row.placeholder || !category ? row.item_id : `${category.prefix}-###`}
                          disabled={disabled || !category} error={!!error} helperText={error ?? " "}
                          sx={{ width: 160 }} slotProps={{ inputLabel: { shrink: true } }}
                          onChange={(e) => setItem(row.level, e.target.value)} />
                        {row.placeholder && <Chip size="small" label="TBD" color="warning" variant="outlined" />}
                      </div>
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {row.star ? "★ " : ""}
                      {row.milestone ?? ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-slate-500">
          {ROLE_LABEL.lead} picks the item for each level from the Item catalog; the {ROLE_LABEL.art} supplies the art. Set
          themes and car models are still to be named (Level Rewards Open Item #2). {placeholders} of
          50 levels still use a TBD placeholder: a Captain who reaches one gets the level-up RC now
          and the item once its catalog row exists.
        </p>
      </div>

      <div className="flex flex-col gap-4 xl:w-96">
        <div className="text-sm flex flex-col gap-1">
          <p className="font-semibold">Rules · read-only</p>
          <span>
            Level-up RC: <b>{levelUpRc ?? "—"}</b> (L2–L50) · same value as{" "}
            <Link to="/economy" className="underline">Economy values</Link>
          </span>
          <span>Cap: Level 50 · LXP stops · &apos;Max level&apos;</span>
          <span>LXP sources: Match EXP 1:1 · Training 200 pts = 1 LXP, max 150/day · Daily Day 2/6 boosts</span>
          <span>Set cars: L5 Common · L11 Rare · L21 Epic · L31 Legendary · L50 Royal</span>
          <span>Other: Rename Card L12 · Royal Drift Trail L45</span>
          <span>Sale: Reward-only · never sold, never in a Battle Pass</span>
          <span>Delivery: Sets 1–3 in the launch build · Sets 4–5 in updates before Hardcore players reach L31</span>
        </div>
        <div className="text-sm flex flex-col gap-1">
          <p className="font-semibold">Checks</p>
          {checks.map((c) => (
            <span key={c.text}
              className={c.ok === false ? "text-red-700" : c.ok ? "text-green-700" : "text-slate-500"}>
              {c.ok === false ? "✕" : c.ok ? "✓" : "ℹ"} {c.text}
            </span>
          ))}
        </div>
        <Alert severity="info">
          Applies at the next config fetch; rewards already granted stay owned. Logged: who, old →
          new, when. Items: {ROLE_LABEL.lead} picks · {ROLE_LABEL.art}. Review: {ROLE_LABEL.design}.
        </Alert>
      </div>
    </div>
  );
};

export default LevelRewardsForm;
