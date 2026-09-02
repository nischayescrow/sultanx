import api from "../../../lib/api";

export type PlateLeaseDoc = {
  id: string;
  plateAssetId: number;
  holderUserId: string;
  holderPlayerId?: string;
  holderName?: string;
  seasonId: number;
  expiresAt: string;
  source: string;
  isActive: boolean;
  isExpired: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export const fetchAllLeases = (
  limit: number,
  page: number,
  activeOnly = false,
) =>
  api.get(
    `/admin/plate-lease/findall?limit=${limit}&page=${page}&activeOnly=${activeOnly}`,
  );

export const fetchLeaseById = (id: string) =>
  api.get(`/admin/plate-lease/find/${id}`);

export const revokeLease = (plateAssetId: number) =>
  api.post(`/admin/plate-lease/revoke/${plateAssetId}`);

export const reclaimExpiredLeases = () =>
  api.post(`/admin/plate-lease/reclaim-expired`);

export const creditWallet = (data: {
  userId: string;
  currency: "RC" | "RG";
  amount: number;
  note?: string;
}) => api.post(`/admin/wallet/credit`, data);

export const fetchWalletBalances = (userId: string) =>
  api.get(`/admin/wallet/balances/${userId}`);
