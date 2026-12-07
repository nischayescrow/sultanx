import api from "../../lib/api";

/** M26d · ADM-17b Test account card (DriftGame `/admin/qa`, via the admin API). */
export type TestAccountStatus = {
  userId: string;
  isTestAccount: boolean;
  /** A real purchase blocks the flag and every gift (Customer Support #21). */
  realPurchase: boolean;
};

export type GiftItem = { id: string; name: string; type: string; rarity: string | null };

export type GiftBody = {
  rc?: number;
  rg?: number;
  /** Level XP; level-ups and level rewards follow as normal. */
  lxp?: number;
  itemId?: string;
  reason: string;
  idempotencyKey: string;
};

const base = (userId: string) => `/admin/test-accounts/${encodeURIComponent(userId)}`;

export const fetchTestAccount = (userId: string) => api.get<TestAccountStatus>(base(userId));

export const fetchGiftItems = () =>
  api.get<{ items: GiftItem[] }>("/admin/test-accounts/catalog/gift-items");

/** Admin only. */
export const setTestAccountFlag = (userId: string, on: boolean, reason: string) =>
  api.post(`${base(userId)}/flag`, { on, reason: reason || undefined });

/** Admin or QA; test accounts only. */
export const giveToTestAccount = (userId: string, body: GiftBody) =>
  api.post(`${base(userId)}/gifts`, body);

/** One key per press of Give, so a retried request is not a second gift. */
export const newGiftKey = (): string =>
  `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
