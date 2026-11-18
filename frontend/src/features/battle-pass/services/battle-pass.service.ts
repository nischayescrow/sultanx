import api from "../../../lib/api";
import type { CatalogItem } from "../battle-pass.type";

/** DriftGame's item master through the admin proxy (read only). */
export const fetchCatalogItems = () =>
  api.get<{ data: CatalogItem[] }>(`/admin/game-config/catalog`);
