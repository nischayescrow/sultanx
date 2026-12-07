import { Injectable } from '@nestjs/common';
import { GameApiService } from '@/modules/game-api/game-api.service';

/** The staff member's own token is forwarded (DriftGame checks the role). */
export interface CatalogCall {
  authorization: string | undefined;
}

const qs = (query: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    // Plain query values only (DriftGame validates them).
    if (
      typeof value !== 'string' &&
      typeof value !== 'number' &&
      typeof value !== 'boolean'
    ) {
      continue;
    }
    if (value === '') continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
};

const enc = encodeURIComponent;

/**
 * M26c · ADM-15 Item catalog, 15b Item editor, 15c Price change sign-off.
 * Every read and write goes through DriftGame's catalog admin API
 * (`catalog/admin/*`, M26 decision 1): it checks the bands, ids, lifecycle,
 * Live Ops / LEAD roles and the second person, writes the audit log and
 * pushes the change to every game server. Nothing here touches Mongo.
 * ADM-15 › Defaults uses DriftGame's config API (`starter` key).
 */
@Injectable()
export class ItemCatalogService {
  constructor(private readonly game: GameApiService) {}

  list(call: CatalogCall, query: Record<string, unknown>) {
    return this.game.get(
      `/catalog/admin/items${qs(query)}`,
      call.authorization,
    );
  }

  item(call: CatalogCall, code: string) {
    return this.game.get(
      `/catalog/admin/items/${enc(code)}`,
      call.authorization,
    );
  }

  nextId(call: CatalogCall, prefix: string) {
    return this.game.get(
      `/catalog/admin/next-id${qs({ prefix })}`,
      call.authorization,
    );
  }

  check(call: CatalogCall, body: Record<string, unknown>) {
    return this.game.post(
      '/catalog/admin/items/check',
      call.authorization,
      body,
    );
  }

  create(call: CatalogCall, body: Record<string, unknown>) {
    return this.game.post('/catalog/admin/items', call.authorization, body);
  }

  edit(call: CatalogCall, code: string, body: Record<string, unknown>) {
    return this.game.patch(
      `/catalog/admin/items/${enc(code)}`,
      call.authorization,
      body,
    );
  }

  priceChanges(call: CatalogCall, query: Record<string, unknown>) {
    return this.game.get(
      `/catalog/admin/price-changes${qs(query)}`,
      call.authorization,
    );
  }

  approve(call: CatalogCall, id: string, reason?: string) {
    return this.game.post(
      `/catalog/admin/price-changes/${enc(id)}/approve`,
      call.authorization,
      reason ? { reason } : {},
    );
  }

  reject(call: CatalogCall, id: string, reason: string) {
    return this.game.post(
      `/catalog/admin/price-changes/${enc(id)}/reject`,
      call.authorization,
      { reason },
    );
  }

  /** ADM-15 › Defaults: the active `starter` config and its version. */
  async defaults(call: CatalogCall) {
    const res = await this.game.get<{
      data: { active: { version: number; payload: Record<string, unknown> } };
    }>('/config/admin/starter', call.authorization);
    return {
      data: {
        version: res.data.active.version,
        default_photo: res.data.active.payload.default_photo ?? null,
        default_frame: res.data.active.payload.default_frame ?? null,
      },
    };
  }

  /**
   * New Defaults: a `starter` draft, then made active (both logged in
   * DriftGame; `starter` editors = Live Ops, Design, Admin).
   */
  async setDefaults(
    call: CatalogCall,
    payload: { default_photo: string; default_frame: string },
    reason: string,
  ) {
    const draft = await this.game.post<{ data: { version: number } }>(
      '/config/admin/starter/drafts',
      call.authorization,
      { payload, reason },
    );
    await this.game.post(
      `/config/admin/starter/versions/${draft.data.version}/activate`,
      call.authorization,
      { reason },
    );
    return this.defaults(call);
  }
}
