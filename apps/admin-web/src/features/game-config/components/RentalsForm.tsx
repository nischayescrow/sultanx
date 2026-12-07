import Alert from "@mui/material/Alert";
import { Link } from "react-router-dom";
import type { RentPrices, RentalsConfig, StoreRentalsKey } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";

const RARITIES = ["epic", "legendary", "royal"] as const;
type Rarity = (typeof RARITIES)[number];

/** Car Trial & Rental › Rental Prices: the typical car price per rarity. */
const CAR_PRICE_RG: Record<Rarity, number> = { epic: 3000, legendary: 6000, royal: 10000 };

const TERMS = [
  { key: "d1", label: "1-day rental", gdd: "≈ 5%" },
  { key: "d3", label: "3-day rental", gdd: "≈ 12%" },
  { key: "d7", label: "7-day rental", gdd: "≈ 20–22%" },
] as const;

const pct = (rg: number, price: number) => `${Math.round((rg / price) * 1000) / 10}%`;

/**
 * ADM-42 "Rentals and Test Drive" (`store.rentals`, Car Trial & Rental).
 * Edits only `rentals`; every other part of the `store` key passes through
 * unchanged. The server stores RG per rarity and term (Rental Prices sheet);
 * the share of the car price is shown next to each value.
 */
const RentalsForm = ({ value, onChange, disabled }: ConfigFormProps<StoreRentalsKey>) => {
  const rentals = value.rentals;
  const set = (next: RentalsConfig) => onChange({ ...value, rentals: next });
  const setPrice = (rarity: Rarity, term: keyof RentPrices, rg: number) =>
    set({
      ...rentals,
      prices: { ...rentals.prices, [rarity]: { ...rentals.prices[rarity], [term]: rg } },
    });
  const badOrder = RARITIES.filter((r) => {
    const p = rentals.prices[r];
    return !(p.d1 < p.d3 && p.d3 < p.d7);
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3">
        <NumberField label="Test Drive budget (min)" min={1} max={60}
          value={rentals.test_drive_minutes} disabled={disabled} width={260}
          helper="Per car, per account. Counts only while driving; can be split over several drives (Car Trial #1–2)."
          onChange={(next) => set({ ...rentals, test_drive_minutes: next ?? 1 })} />
      </div>

      <p className="font-semibold">Rental prices (RG)</p>
      <table className="text-sm" aria-label="Rental prices by rarity">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1 pr-6">Car rarity</th>
            {TERMS.map((t) => (
              <th key={t.key} className="py-1 pr-6">
                {t.label}
                <span className="block font-normal">GDD {t.gdd} of the car's RG price</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RARITIES.map((r) => (
            <tr key={r} className="border-t border-slate-100">
              <td className="py-2 pr-6 capitalize">
                {r}
                <span className="block text-slate-500">
                  car {CAR_PRICE_RG[r].toLocaleString()} RG
                </span>
              </td>
              {TERMS.map((t) => (
                <td key={t.key} className="py-2 pr-6">
                  <NumberField label={`${r} ${t.label}`} min={1} max={100000}
                    value={rentals.prices[r][t.key]} disabled={disabled} width={140}
                    helper={pct(rentals.prices[r][t.key], CAR_PRICE_RG[r])}
                    onChange={(next) => setPrice(r, t.key, next ?? 1)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {badOrder.length > 0 && (
        <Alert severity="warning">
          A longer rental must cost more (1 day &lt; 3 days &lt; 7 days): {badOrder.join(", ")}.
          The server refuses this version.
        </Alert>
      )}
      <p className="text-sm text-slate-500">
        Rare cars are never rented and exclusives are never test-driven or rented (Car Trial #4).
        Rentals are never discounted (Discount Engine #5).
      </p>

      <p className="font-semibold">NT-015 rental-ending lead times</p>
      <div className="flex flex-wrap gap-3">
        <NumberField label="7-day rental (hours before end)" min={1} max={72}
          value={rentals.expiring_hours.long} disabled={disabled} width={260}
          helper="GDD T-24h (Notifications › Triggers, NT-015)."
          onChange={(next) =>
            set({ ...rentals, expiring_hours: { ...rentals.expiring_hours, long: next ?? 1 } })
          } />
        <NumberField label="1- and 3-day rental (hours before end)" min={1} max={24}
          value={rentals.expiring_hours.short} disabled={disabled} width={260}
          helper="GDD T-6h (Notifications › Triggers, NT-015)."
          onChange={(next) =>
            set({ ...rentals, expiring_hours: { ...rentals.expiring_hours, short: next ?? 1 } })
          } />
      </div>

      <p className="text-sm text-slate-500">
        The Day 5 Daily Reward rental length is set per week on{" "}
        <Link className="underline" to="/daily-reward-calendar">Daily Reward</Link>.
      </p>
    </div>
  );
};

export default RentalsForm;
