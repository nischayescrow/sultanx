import type { DailyRotationItem } from "./game-config.type";

/** Permanent catalog id (Categories: PREFIX-###, kit items CAR-###-K#). */
export const ITEM_ID = /^[A-Z]{3}-\d{3}(-K\d)?$/;

/** Catalog car id of the week's Thursday drop car. */
export const CAR_ID = /^CAR-\d{3}$/;

/** Day 5 rental default (Daily_Reward R15: 30 min). */
export const blankRental = () => ({ car_id: null as string | null, minutes: 30 });

export const blankItem = (): DailyRotationItem => ({
  item_id: "",
  name: { en: "", ar: null },
  asset_ref: null,
});
