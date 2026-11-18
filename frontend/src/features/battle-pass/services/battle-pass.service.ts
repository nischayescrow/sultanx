import api from "../../../lib/api";
import type { CatalogItem } from "../battle-pass.type";

/** The admin server's current time (ISO), for pass status on the server clock. */
export const fetchServerNow = () => api.get<{ data: string }>(`/admin/game-config/now`);

/** DriftGame's item master through the admin proxy (read only). */
export const fetchCatalogItems = () =>
  api.get<{ data: CatalogItem[] }>(`/admin/game-config/catalog`);
