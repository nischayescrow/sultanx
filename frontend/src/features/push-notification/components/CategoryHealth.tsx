import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { fetchCategoryHealth } from "../services/push-notification.service";
import { apiError } from "../push-notification.type";

type Row = {
  category: string;
  sent: number;
  killSwitch: "on" | "off" | "none";
};

type Health = {
  sendsAllowed: boolean;
  quietHourSkips: number;
  optInRate: number | null;
  optOutRate: number | null;
  categories: Row[];
};

const switchLabel = (value: Row["killSwitch"]) => {
  if (value === "off") return "Off";
  if (value === "none") return "No category switch";
  return "On";
};

const CategoryHealth = () => {
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    fetchCategoryHealth()
      .then((res) => setHealth(res.data.data))
      .catch((error) => {
        if (error?.response?.status !== 401) toast.error(apiError(error));
      });
  }, []);

  if (!health) return null;

  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <p className="text-sm text-slate-600">
        Sends are counted from the send log and leave out test sends. Opt-in
        and opt-out rates stay empty until the game writes permission and
        category preferences.
      </p>
      <div className="flex flex-wrap gap-6 text-sm">
        <p>Global sends: {health.sendsAllowed ? "allowed" : "stopped"}</p>
        <p>Quiet-hour skips: {health.quietHourSkips}</p>
        <p>Opt-in rate: —</p>
        <p>Opt-out rate: —</p>
      </div>
      <table className="text-sm w-full">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-2">Category</th>
            <th>Sends</th>
            <th>Kill switch</th>
          </tr>
        </thead>
        <tbody>
          {health.categories.map((row) => (
            <tr key={row.category} className="border-t border-slate-200">
              <td className="py-2">{row.category}</td>
              <td>{row.sent}</td>
              <td>{switchLabel(row.killSwitch)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default CategoryHealth;
