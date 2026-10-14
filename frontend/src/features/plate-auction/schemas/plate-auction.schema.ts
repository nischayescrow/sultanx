import * as z from "zod";

export const AuctionFormSchema = z.object({
  plateAssetId: z.number().int().min(0),
  seasonId: z.number().int().min(0).optional(),
  startsAt: z
    .string()
    .optional()
    .refine((v) => !v || !Number.isNaN(new Date(v).getTime()), {
      message: "Invalid start time",
    }),
  durationHours: z.number().int().min(1),
  reservePrice: z.number().min(0),
  minBid: z.number().min(1),
  bidIncrement: z.number().min(1),
});

export type AuctionFormType = z.infer<typeof AuctionFormSchema>;

/** Backend defaults (PLATE_AUCTION_DEFAULTS); plate and season are picked per auction. */
export const auctionDefaultValues: Partial<AuctionFormType> = {
  durationHours: 48,
  reservePrice: 5000,
  minBid: 1000,
  bidIncrement: 100,
};

/** ISO date → value for an `<input type="datetime-local">` in local time. */
export const toLocalDateTimeInput = (date: string | Date) => {
  const d = new Date(date);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};

export const toAuctionPayload = (data: AuctionFormType) => ({
  plateAssetId: data.plateAssetId,
  ...(data.seasonId ? { seasonId: data.seasonId } : {}),
  ...(data.startsAt ? { startsAt: new Date(data.startsAt).toISOString() } : {}),
  durationHours: data.durationHours,
  reservePrice: data.reservePrice,
  minBid: data.minBid,
  bidIncrement: data.bidIncrement,
});
