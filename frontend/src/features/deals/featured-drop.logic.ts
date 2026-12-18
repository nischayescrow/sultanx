/**
 * BF80 · Store Design #9 / #13 (Maulik §148, Ashish §98 #7 / §100): "a week is
 * never skipped". A drop row with `featured` runs ONE earlier car instead of a
 * new one:
 *  - 'car_of_week': the launch month (the GST month of the first drop), with a
 *    Drop 01 car; players see 'Car of the week', push NT-010 variant C.
 *  - 'redrop': after the launch month, one car from any earlier drop (not
 *    voted, no rest needed); players see 'RE-DROP · [name]', push variant D.
 * Mirrors the game's `store.drops[].featured` rules (the game re-checks on save).
 * No imports of app code: this file is unit-tested with node --test.
 */
export const FEATURED_KINDS = ["car_of_week", "redrop"] as const;
export type FeaturedKind = (typeof FEATURED_KINDS)[number];

export const FEATURED_LABEL: Record<FeaturedKind, string> = {
  car_of_week: "Car of the week (launch month)",
  redrop: "Re-Drop of an earlier car (after the launch month)",
};

/** Rarity pairs of Car of the week (Store Design #9): a hint, the admin picks the same rarity as the late car. */
export const CAR_OF_WEEK_PAIRS = "Legendary → CAR-003 Night Matte (highest Drop 01 car) · Epic → CAR-003 Night Matte · Common → CAR-002 Sandstorm · Rare → CAR-004 Dune Runner";

export const FEATURED_COPY = {
  field: "Earlier car (Store Design #9)",
  none: "No: a new drop",
  intro:
    "If a planned car is not in the game in time, that Thursday runs one earlier car: one car, no accessories, sold at full price with no deal, no NEW tag and no Debut pedestal, shown in the Current Drop banner.",
  car_of_week: `Launch month only, with a Drop 01 car of the late car's rarity: ${CAR_OF_WEEK_PAIRS}. Content Plan weeks: 7 Jan Stallion Gold (Legendary), 14 Jan Desert Pearl (Epic), 21 Jan Oasis Green (Common), 28 Jan Red Dune (Rare).`,
  redrop:
    "Any earlier car, not voted and no rest needed. A car in the Archive goes Live again in the catalog (ADM-15) first. Battle Pass items, Day-7 exclusives, member cars, event and Cup rewards never return (Content Plan #14).",
};

/** What the players will see and get for a featured week (the ADM-11 switch). */
export function featuredPreview(kind: FeaturedKind, dropName: string, carName: string) {
  const name = carName.trim() || "{car_name}";
  return kind === "car_of_week"
    ? {
        label: "Car of the week",
        variant: "C",
        pushTitle: `${name} is Car of the week`,
        pushBody: "See it in the Showroom tonight.",
        button: "See the Car",
      }
    : {
        label: `RE-DROP · ${dropName.trim() || "[name]"}`,
        variant: "D",
        pushTitle: `${name} is back`,
        pushBody: "Tonight's Re-Drop is in the Showroom.",
        button: "See the Car",
      };
}

export const FEATURED_PUSH_NOTE =
  "NT-010 variant above replaces the normal drop push for everyone that week. It is not an A/B arm: EX-034 gives no variant that week.";

export type FeaturedRow = { cars: string[]; accessories: string[]; at: string; featured?: FeaturedKind | null };

const GST_MS = 4 * 3_600_000;
const gstMonth = (at: string): string =>
  Number.isNaN(Date.parse(at)) ? "" : new Date(Date.parse(at) + GST_MS).toISOString().slice(0, 7);

/** The first normal drop (Drop 01): its opening time and cars. */
export const launchOf = (others: readonly FeaturedRow[]): { at: string; cars: string[] } | null => {
  const normal = others.filter((d) => !d.featured && !Number.isNaN(Date.parse(d.at)));
  if (!normal.length) return null;
  const first = normal.reduce((a, b) => (Date.parse(b.at) < Date.parse(a.at) ? b : a));
  return { at: first.at, cars: first.cars };
};

/** Cars that opened in a normal (new-car) drop before `at`. */
export const earlierCars = (others: readonly FeaturedRow[], at: string): string[] => {
  const t = Date.parse(at);
  if (Number.isNaN(t)) return [];
  const out = new Set<string>();
  for (const d of others) {
    if (d.featured || Date.parse(d.at) >= t) continue;
    d.cars.forEach((c) => out.add(c));
  }
  return [...out];
};

/** Why a `featured` drop breaks the rules, else []. */
export function featuredIssues(drop: FeaturedRow, others: readonly FeaturedRow[]): string[] {
  if (!drop.featured) return [];
  const out: string[] = [];
  if (drop.cars.length !== 1) out.push("An earlier-car week has exactly one car");
  if (drop.accessories.length > 0) out.push("An earlier-car week has no accessories");
  const car = drop.cars[0];
  const launch = launchOf(others);
  const launchMonth = launch ? gstMonth(launch.at) : "";
  const month = gstMonth(drop.at);
  if (car !== undefined && !earlierCars(others, drop.at).includes(car)) out.push(`${car} must be in an earlier drop`);
  if (drop.featured === "car_of_week") {
    if (month !== launchMonth) out.push(`Car of the week runs only in the launch month (${launchMonth || "no first drop"}); later use the Re-Drop kind`);
    if (car !== undefined && !(launch?.cars ?? []).includes(car)) out.push(`${car} is not a Drop 01 car (Car of the week uses Drop 01 cars)`);
  } else if (launchMonth && month <= launchMonth) {
    out.push(`A Re-Drop week runs only after the launch month (${launchMonth}); in the launch month use Car of the week`);
  }
  return out;
}
