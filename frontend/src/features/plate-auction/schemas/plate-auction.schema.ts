import * as z from "zod";

export const AuctionFormSchema = z.object({
  plateAssetId: z.number().int().min(1),
  seasonId: z.number().int().min(1).optional(),
  startsAt: z.string().optional(),
  durationHours: z.number().int().min(1),
  reservePrice: z.number().min(0),
  minBid: z.number().min(1),
  bidIncrement: z.number().min(1),
});

export type AuctionFormType = z.infer<typeof AuctionFormSchema>;

export const auctionDefaultValues: AuctionFormType = {
  plateAssetId: 9001,
  durationHours: 48,
  reservePrice: 5000,
  minBid: 1000,
  bidIncrement: 100,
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
