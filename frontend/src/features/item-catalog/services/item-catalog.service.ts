import api from "../../../lib/api";
import type {
  CatalogDefaults,
  CatalogList,
  CatalogTab,
  EditItemBody,
  ItemCheck,
  ItemDetail,
  NewItemBody,
  PriceChange,
} from "../item-catalog.type";

/** M26c · ADM-15 / 15b / 15c through the admin API (DriftGame `catalog/admin/*`). */
const BASE = "/admin/item-catalog";

/** Rows per catalog page (DriftGame allows up to 500; the seed alone is ~480). */
export const CATALOG_PAGE_SIZE = 100;
/** Rows per ADM-15c page (DriftGame allows up to 100). */
export const PRICE_CHANGES_PAGE_SIZE = 50;

export const fetchCatalog = (query: {
  tab: CatalogTab;
  q?: string;
  lifecycle?: string;
  page?: number;
  limit?: number;
}) =>
  api.get<CatalogList>(`${BASE}/items`, {
    params: {
      ...query,
      page: query.page ?? 1,
      limit: query.limit ?? CATALOG_PAGE_SIZE,
      q: query.q || undefined,
    },
  });

export const fetchCatalogItem = (code: string) =>
  api.get<{ data: ItemDetail }>(`${BASE}/items/${encodeURIComponent(code)}`);

export const fetchNextId = (prefix: string) =>
  api.get<{ data: { code: string; assetId: number } }>(`${BASE}/next-id`, {
    params: { prefix },
  });

export const checkNewItem = (body: NewItemBody) =>
  api.post<{ data: ItemCheck }>(`${BASE}/items/check`, { mode: "create", ...body });

export const checkEdit = (code: string, body: EditItemBody) =>
  api.post<{ data: ItemCheck }>(`${BASE}/items/check`, { mode: "edit", code, ...body });

export const createItem = (body: NewItemBody) =>
  api.post<{ data: ItemDetail }>(`${BASE}/items`, body);

export const editItem = (code: string, body: EditItemBody) =>
  api.patch<{ data: ItemDetail; priceChange: PriceChange | null }>(
    `${BASE}/items/${encodeURIComponent(code)}`,
    body,
  );

export const fetchPriceChanges = (status?: string, page = 1) =>
  api.get<{ data: PriceChange[]; total: number }>(`${BASE}/price-changes`, {
    params: { status: status || undefined, page, limit: PRICE_CHANGES_PAGE_SIZE },
  });

export const approvePriceChange = (id: string, password: string, reason?: string) =>
  api.post<{ data: PriceChange }>(`${BASE}/price-changes/${id}/approve`, {
    password,
    ...(reason ? { reason } : {}),
  });

export const rejectPriceChange = (id: string, reason: string) =>
  api.post<{ data: PriceChange }>(`${BASE}/price-changes/${id}/reject`, { reason });

export const fetchCatalogDefaults = () =>
  api.get<{ data: CatalogDefaults }>(`${BASE}/defaults`);

export const saveCatalogDefaults = (body: {
  default_photo: string;
  default_frame: string;
  reason: string;
}) => api.put<{ data: CatalogDefaults }>(`${BASE}/defaults`, body);
