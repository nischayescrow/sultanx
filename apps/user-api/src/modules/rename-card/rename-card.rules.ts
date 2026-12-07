/**
 * M21 · STO-27 Rename Card packs (Store Catalog #5): 1 card 250 RG · 3 cards
 * 600 RG · 5 cards 900 RG. RG only (RC never accepted, and a purchase never
 * credits RC); never discounted (Discount Engine #5: Rename Cards use their
 * own fixed 1 / 3 / 5 ladder); sold only on the Store's Rename entry.
 */
export const RENAME_CARD_ITEM = 'RNC-001';

export const RENAME_CARD_PACKS: ReadonlyArray<{
  cards: number;
  priceRg: number;
}> = [
  { cards: 1, priceRg: 250 },
  { cards: 3, priceRg: 600 },
  { cards: 5, priceRg: 900 },
];

/** Store order SKU of a pack (`discount.ts` keeps `rename:` off every deal). */
export const renamePackSku = (cards: number) => `rename:${cards}`;

export function renamePack(
  cards: number,
): { cards: number; priceRg: number } | null {
  return RENAME_CARD_PACKS.find((p) => p.cards === cards) ?? null;
}
