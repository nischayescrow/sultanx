import api from "../../../lib/api";

export type PlateAuctionDoc = {
  id: string;
  plateAssetId: number;
  seasonId: number;
  status: string;
  startsAt: string;
  endsAt: string;
  reservePrice: number;
  minBid: number;
  bidIncrement: number;
  currentHighestBid: number;
  currentHighestBidderId: string | null;
  bidCount: number;
  reserveMet: boolean;
  winnerUserId: string | null;
  finalPrice: number | null;
  closeReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export const fetchAllAuctions = (limit: number, page: number) =>
  api.get(`/admin/plate-auction/findall?limit=${limit}&page=${page}`);

export const fetchAuctionById = (id: string) =>
  api.get(`/admin/plate-auction/find/${id}`);

export const createAuction = (data: unknown) =>
  api.post(`/admin/plate-auction/create`, data);

export const updateAuction = (id: string, data: unknown) =>
  api.patch(`/admin/plate-auction/update/${id}`, data);

export const deleteAuction = (id: string) =>
  api.delete(`/admin/plate-auction/delete/${id}`);

export const openAuction = (id: string) =>
  api.post(`/admin/plate-auction/open/${id}`);

export const closeAuction = (id: string) =>
  api.post(`/admin/plate-auction/close/${id}`);

export const cancelAuction = (id: string) =>
  api.post(`/admin/plate-auction/cancel/${id}`);

export const seedDemoPlate = () =>
  api.post(`/admin/plate-auction/seed-demo-plate`);
