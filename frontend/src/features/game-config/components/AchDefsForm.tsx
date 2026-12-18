import { ROLE_LABEL } from "../../../lib/access/role-labels";
import Alert from "@mui/material/Alert";
import { Link } from "react-router-dom";
import type { AchDefsConfig } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";

const TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Royal"] as const;

/** GDD names (Achievements › Achievements sheet); ids are permanent. */
const NAMES: Record<string, { name: string; meaning: string; task: string }> = {
  "ACH-001": { name: "Malik Al-Maydan", meaning: "King of the Arena", task: "Win Duels" },
  "ACH-002": { name: "Silsilat Al-Naar", meaning: "Chain of Fire", task: "Win streak (best)" },
  "ACH-003": { name: "Akhir Al-Abtal", meaning: "Last of the Champions", task: "Win Elimination" },
  "ACH-004": { name: "Samt Al-Maydan", meaning: "Silence of the Arena", task: "Finish top 2" },
  "ACH-005": { name: "Ain Al-Sahra", meaning: "Eye of the Desert", task: "Photo snaps" },
  "ACH-006": { name: "Sayyid Al-Tahaddi", meaning: "Master of Challenge", task: "Win Micro Challenges" },
  "ACH-007": { name: "Faris Al-Sahra", meaning: "Rider of the Desert", task: "Drift points" },
};

const MODE_LABEL: Record<string, string> = {
  drift_duel: "Drift Duel",
  elimination: "Elimination",
  drift_club: "Drift Club",
};

/** Tiers whose threshold does not rise above the previous one. */
const notRising = (thresholds: number[]) =>
  thresholds.some((t, i) => i > 0 && t <= thresholds[i - 1]);

/**
 * ADM-46 Achievements (`ach_defs` key, DESIGN and ADMIN edit): the five tier
 * thresholds per achievement are config; titles, frames and the counting
 * rules change only in the GDD, so they are shown read-only.
 */
const AchDefsForm = ({
  value,
  onChange,
  disabled,
  tierRc,
}: ConfigFormProps<AchDefsConfig> & { tierRc: number | null }) => {
  const setThreshold = (row: number, tier: number, next: number) =>
    onChange({
      ...value,
      achievements: value.achievements.map((a, i) =>
        i === row
          ? { ...a, thresholds: a.thresholds.map((t, j) => (j === tier ? next : t)) }
          : a,
      ),
    });
  const bad = value.achievements.filter((a) => notRising(a.thresholds));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline gap-3">
        <p className="font-semibold">Thresholds · Bronze / Silver / Gold / Platinum / Royal</p>
        <span className="text-sm text-slate-500">Lifetime totals</span>
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm" aria-label="Achievement thresholds">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">ID</th>
              <th className="py-1 pr-4">Achievement</th>
              <th className="py-1 pr-4">Mode · task</th>
              {TIERS.map((t) => (
                <th key={t} className="py-1 pr-4">{t}</th>
              ))}
              <th className="py-1 pr-4">Titles</th>
              <th className="py-1">Royal frame</th>
            </tr>
          </thead>
          <tbody>
            {value.achievements.map((a, row) => (
              <tr key={a.id} className="border-t border-slate-100 align-top">
                <td className="py-2 pr-4 font-semibold whitespace-nowrap">{a.id}</td>
                <td className="py-2 pr-4">
                  <span className="font-semibold">{NAMES[a.id]?.name ?? a.id}</span>{" "}
                  <span className="text-slate-500">{NAMES[a.id]?.meaning}</span>
                </td>
                <td className="py-2 pr-4">
                  {MODE_LABEL[a.mode] ?? a.mode} · {NAMES[a.id]?.task ?? a.task_key}
                </td>
                {a.thresholds.map((t, tier) => (
                  <td key={tier} className="py-2 pr-4">
                    <NumberField label={`${a.id} ${TIERS[tier]}`} min={1} max={1000000000}
                      value={t} disabled={disabled} width={130} helper=" "
                      onChange={(next) => setThreshold(row, tier, next ?? 1)} />
                  </td>
                ))}
                <td className="py-2 pr-4 text-slate-500 whitespace-nowrap">
                  {a.titles[0]}…{a.titles[a.titles.length - 1].replace(/^TTL-/, "")}
                </td>
                <td className="py-2 text-slate-500 whitespace-nowrap">Art pending</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bad.length > 0 && (
        <Alert severity="error">
          Each row must rise Bronze → Royal: {bad.map((a) => a.id).join(", ")}.
        </Alert>
      )}
      <p className="text-sm text-slate-500">
        Drift Club thresholds (ACH-005/006/007) are set from soft-launch data. Royal frame: each
        Royal title&apos;s own animated frame, same slot and Title category; the {ROLE_LABEL.art} supplies the art.
      </p>

      <div className="text-sm flex flex-col gap-1">
        <p className="font-semibold">Rules · read-only</p>
        <span>
          Reward per tier: 1 Player Title + achievement tier RC ({tierRc ?? "—"} RC ·{" "}
          <Link className="text-blue-700 underline" to="/economy">Economy values</Link>)
        </span>
        <span>
          Title frames: Bronze–Platinum shared tier plates (bronze, silver, gold, amethyst) ·
          Royal: its own animated frame
        </span>
        <span>Seal: the neutral 'Achievement' seal on every achievement title</span>
        <span>Counting: Auto Rooms only · Drift Club public rooms count · Custom and private rooms never</span>
        <span>Modes: Drift Duel, Elimination, Drift Club · others have no achievements yet</span>
        <span>Sale: earned only · never sold, never in a Battle Pass</span>
      </div>
    </div>
  );
};

export default AchDefsForm;
