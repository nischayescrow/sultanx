import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetRarity, AssetType } from '../assetData/schemas/assetData.schema';
import {
  CATALOG,
  CATALOG_BY_REF,
  catalogItem,
  type CatalogItem,
  type CatalogLifecycle,
} from '../catalog/catalog.data';
import { SEED_EDITABLE_FIELDS, seedItem } from '../catalog/catalog-overlay';
import { CatalogLiveService } from '../catalog/catalog-live.service';
import {
  CAR_PRICES,
  EARNED_EDITION_RC,
  PRICE_BANDS,
  priceChecks,
} from '../catalog/catalog.rules';
import {
  CatalogAdminRepository,
  type CatalogItemRowLean,
  type CatalogPriceChangeLean,
} from '../catalog/repositories/catalog-admin.repository';
import { CatalogPriceChangeStatus } from '../catalog/schemas/catalog-item-row.schema';
import { RemoteConfigService } from '../config/config.service';
import { StoreClock } from '../store/front/store-clock';
import { StoreContextService } from '../store/front/store-context.service';
import { releaseIndex, type ReleaseIndex } from '../store/front/store-items';
import { UserRole } from '../user/schemas/user.schema';
import {
  CATALOG_TABS,
  checkItem,
  editScope,
  effectiveLifecycle,
  kitItemsFor,
  lifecycleMoveIssue,
  lifecycleNote,
  nameIssue,
  needsSignOff,
  newAssetId,
  nextItemCode,
  PREFIXES,
  prefixOf,
  type PricePoint,
  pricePoint,
  redropFor,
  type RedropRow,
  relistIssue,
  samePrice,
  tabOf,
} from './catalog-admin.rules';
import type {
  ChangesQuery,
  CheckBody,
  CreateBody,
  EditBody,
  ListQuery,
} from './dto/catalog-admin.schemas';

export const CATALOG_INVALID = 'CATALOG_INVALID';
export const CATALOG_READ_ONLY = 'CATALOG_READ_ONLY';
export const CATALOG_REASON_REQUIRED = 'CATALOG_REASON_REQUIRED';
export const CATALOG_SAME_PERSON = 'CATALOG_SAME_PERSON';
export const CATALOG_NOT_WAITING = 'CATALOG_NOT_WAITING';
export const CATALOG_NOT_APPROVER = 'CATALOG_NOT_APPROVER';
/** BF33 · Store Design #13: Archived → Live only through an open Re-Drop. */
export const CATALOG_REDROP_ONLY = 'CATALOG_REDROP_ONLY';

/** The staff member calling (AdminGuard sets the role). */
export interface CatalogActor {
  actorId: string | null;
  role: UserRole;
}

const oidOf = (id: string | null): Types.ObjectId | null =>
  id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;

const invalid = (issues: string[]) =>
  new BadRequestException({
    code: CATALOG_INVALID,
    message: issues[0] ?? 'Invalid item',
    issues,
  });

/** Fields of a created item kept in its row (the rest is lifecycle / release). */
function fieldsOf(item: CatalogItem): Record<string, unknown> {
  const { code, lifecycle, releaseAt, ...rest } = item;
  void code;
  void lifecycle;
  void releaseAt;
  return structuredClone(rest);
}

/** A seed item's row: only the editable fields that differ from the seed. */
function seedDiff(
  seed: Readonly<CatalogItem>,
  next: CatalogItem,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of SEED_EDITABLE_FIELDS) {
    const want = (next as unknown as Record<string, unknown>)[key] ?? null;
    const base = (seed as unknown as Record<string, unknown>)[key] ?? null;
    if (want !== base) out[key] = want;
  }
  return out;
}

const PRICE_KEYS = ['priceRc', 'priceRg', 'rarity'] as const;
const TEXT_KEYS = ['name', 'description', 'art'] as const;
const ALL_KEYS = [
  ...TEXT_KEYS,
  ...PRICE_KEYS,
  'lifecycle',
  'releaseAt',
] as const;
type EditKey = (typeof ALL_KEYS)[number];

/** Royal items sold in the store are Limited (Store Design #8; Categories). */
function withRoyalLimited(item: CatalogItem): CatalogItem {
  return item.rarity === AssetRarity.ROYAL && item.source === 'store'
    ? { ...item, limited: true }
    : item;
}

/**
 * M26c · ADM-15 Item catalog, 15b Item editor, 15c Price change sign-off
 * (Lobby Config #11 + #31, Store Catalog #11 + #12, Server & Backend #11).
 *
 * - Every write goes to `catalog_items` (never deleted) and the assetData
 *   mirror, is logged (ADM-39) and reaches every replica at once.
 * - Prices stay inside the rarity bands; outside = refused (GDD change first).
 * - A price / rarity change on a Live item waits for Bilkesh (LEAD; ADMIN
 *   also signs): another person than the requester. A live deal on the item
 *   holds an approved change until the deal ends. Owned items are never
 *   repriced or taken back: nothing here touches inventories or wallets.
 * - Clients read the live catalog; a changed price changes the store card's
 *   price version, so an open STO-11 gets STO-11b "Price changed" (BF12).
 */
@Injectable()
export class CatalogAdminService {
  private readonly logger = new Logger(CatalogAdminService.name);

  constructor(
    private readonly repo: CatalogAdminRepository,
    private readonly live: CatalogLiveService,
    private readonly assets: AssetDataService,
    private readonly audit: AdminAuditService,
    private readonly config: RemoteConfigService,
    private readonly clock: StoreClock,
    private readonly store: StoreContextService,
  ) {}

  // ---------------------------------------------------------------- reads

  private async calendar(): Promise<{
    rel: ReleaseIndex;
    now: Date;
    redrops: readonly RedropRow[];
  }> {
    const cfg = await this.config.get('store');
    return {
      rel: releaseIndex(cfg.drops),
      now: this.clock.now(),
      redrops: cfg.redrops ?? [],
    };
  }

  private lifecycle(
    item: CatalogItem,
    cal: { rel: ReleaseIndex; now: Date },
  ): CatalogLifecycle {
    return effectiveLifecycle(item, cal.rel.releasedAt(item.code), cal.now);
  }

  private rowView(
    item: CatalogItem,
    cal: { rel: ReleaseIndex; now: Date },
    open: CatalogPriceChangeLean | undefined,
  ) {
    return {
      code: item.code,
      name: item.name,
      tab: tabOf(item),
      category: PREFIXES[prefixOf(item.code)]?.label ?? null,
      type: item.type,
      rarity: item.rarity,
      priceRc: item.priceRc,
      priceRg: item.priceRg,
      packs: item.packs ?? null,
      lifecycle: this.lifecycle(item, cal),
      note: lifecycleNote(item),
      scope: editScope(item),
      source: item.source,
      limited: item.limited,
      earnedEdition: item.earnedEdition,
      placeholder: item.placeholder,
      created: !seedItem(item.code),
      pending: open ? this.changeView(open) : null,
    };
  }

  async list(q: ListQuery) {
    const cal = await this.calendar();
    const open = new Map<string, CatalogPriceChangeLean>();
    for (const ch of await this.repo.openChanges()) {
      if (!open.has(ch.code)) open.set(ch.code, ch);
    }
    const all = CATALOG.items.map((item) =>
      this.rowView(item, cal, open.get(item.code)),
    );
    const tabs = [
      { tab: 'All', count: all.length },
      ...CATALOG_TABS.map((tab) => ({
        tab,
        count: all.filter((r) => r.tab === tab).length,
      })),
    ];
    const needle = q.q?.toLowerCase();
    const rows = all.filter(
      (r) =>
        (q.tab === 'All' || r.tab === q.tab) &&
        (!q.lifecycle || r.lifecycle === q.lifecycle) &&
        (!needle ||
          r.code.toLowerCase().includes(needle) ||
          r.name.toLowerCase().includes(needle)),
    );
    const start = (q.page - 1) * q.limit;
    return {
      data: rows.slice(start, start + q.limit),
      total: rows.length,
      tabs,
      waitingSignOff: [...open.values()].filter(
        (ch) => ch.status === CatalogPriceChangeStatus.WAITING,
      ).length,
    };
  }

  /** Price band for an item's rarity (Categories › Rarity & Prices). */
  bandOf(item: Pick<CatalogItem, 'type' | 'rarity' | 'earnedEdition'>) {
    const rarity = item.rarity ?? '';
    if (item.earnedEdition) {
      return { kind: 'earned' as const, rc: EARNED_EDITION_RC, rg: null };
    }
    if (item.type === AssetType.CAR_SKIN) {
      const car = CAR_PRICES[rarity];
      return {
        kind: 'car' as const,
        rc: car?.rc ? ([car.rc, car.rc] as [number, number]) : null,
        rg: car?.rg ? ([car.rg, car.rg] as [number, number]) : null,
      };
    }
    const band = PRICE_BANDS[rarity];
    return {
      kind: 'band' as const,
      rc: band?.rc ?? null,
      rg: band?.rg ?? null,
    };
  }

  async detail(code: string) {
    const item = catalogItem(code);
    if (!item) throw new NotFoundException(`Unknown item id ${code}`);
    const cal = await this.calendar();
    const row = await this.repo.row(code);
    const { rows: changes } = await this.repo.listChanges(
      { code },
      { limit: 20, skip: 0 },
    );
    const open = changes.find(
      (ch) =>
        ch.status === CatalogPriceChangeStatus.WAITING ||
        ch.status === CatalogPriceChangeStatus.APPROVED,
    );
    const seed = seedItem(code);
    const releasedAt = cal.rel.releasedAt(code);
    return {
      ...this.rowView(item, cal, open),
      description: item.description,
      art: item.art ?? null,
      assetId: item.assetId,
      modelCode: item.modelCode,
      carCode: item.carCode,
      kit: (item.kit ?? []).map((k) => ({
        code: k,
        name: catalogItem(k)?.name ?? k,
      })),
      release: {
        mode: item.releaseAt ? ('date' as const) : ('drop' as const),
        at: item.releaseAt ?? null,
        releasedAt: releasedAt ? releasedAt.toISOString() : null,
        gdd: item.release,
      },
      storedLifecycle: item.lifecycle ?? null,
      // BF33 · Store Design #13: an Archived item goes Live only while a
      // Re-Drop that lists it is open (ADM-15b disables Live otherwise).
      relist:
        this.lifecycle(item, cal) === 'archived'
          ? {
              allowed:
                relistIssue(
                  item.code,
                  'archived',
                  'live',
                  cal.redrops,
                  cal.now,
                ) === null,
              redrop: redropFor(item.code, cal.redrops, cal.now),
            }
          : null,
      seed: seed
        ? {
            name: seed.name,
            rarity: seed.rarity,
            priceRc: seed.priceRc,
            priceRg: seed.priceRg,
          }
        : null,
      band: this.bandOf(item),
      checks: checkItem(item, { isNew: false }),
      rev: row?.rev ?? 0,
      changes: changes.map((ch) => this.changeView(ch)),
    };
  }

  nextId(prefix: string) {
    const def = PREFIXES[prefix];
    if (!def?.creatable) {
      throw invalid([`${prefix} items can't be added in admin`]);
    }
    const code = nextItemCode(prefix, CATALOG.items);
    if (!code) throw invalid([`no free ${prefix} id left`]);
    return {
      code,
      assetId: newAssetId(code),
      type: def.type,
      category: def.label,
    };
  }

  // ---------------------------------------------------------------- create

  /** The item (and a car's kit) a create body would add; issues refuse it. */
  private async draftNew(body: CreateBody): Promise<{
    item: CatalogItem;
    kit: CatalogItem[];
    releaseAt: Date | null;
    issues: string[];
    warnings: string[];
  }> {
    const issues: string[] = [];
    const def = PREFIXES[body.prefix];
    if (!def?.creatable) {
      throw invalid([`${body.prefix} items can't be added in admin`]);
    }
    const code = nextItemCode(body.prefix, CATALOG.items);
    if (!code) throw invalid([`no free ${body.prefix} id left`]);
    const now = this.clock.now();
    let releaseAt = body.releaseAt ? new Date(body.releaseAt) : null;
    if (body.lifecycle === 'live') {
      if (releaseAt && releaseAt.getTime() > now.getTime()) {
        issues.push(
          'a Live item is released now: pick Scheduled for a later date',
        );
      }
      releaseAt ??= now;
    }
    if (
      body.lifecycle === 'scheduled' &&
      releaseAt &&
      releaseAt.getTime() <= now.getTime()
    ) {
      issues.push('a Scheduled release date is in the future');
    }
    const isCar = def.type === AssetType.CAR_SKIN;
    if (!isCar && body.modelCode) {
      issues.push('only a themed car has a car model');
    }
    if (isCar) {
      const model = body.modelCode ? catalogItem(body.modelCode) : undefined;
      if (body.modelCode && model?.type !== AssetType.CAR_MODEL) {
        issues.push(`${body.modelCode} is not a car model`);
      }
    }
    const item = withRoyalLimited({
      code,
      type: def.type,
      assetId: newAssetId(code),
      name: body.name,
      rarity: body.rarity as AssetRarity,
      priceRc: body.priceRc,
      priceRg: body.priceRg,
      free: false,
      limited: false,
      hidden: false,
      neverSold: false,
      earnedEdition: false,
      source: 'store',
      carCode: null,
      kitSlot: null,
      modelCode: isCar ? body.modelCode : null,
      release: null,
      placeholder: !body.art,
      description: body.description,
      legacy: null,
      art: body.art,
    });
    const kit = isCar ? kitItemsFor(item, CATALOG.kitLadder) : [];
    if (isCar) {
      item.kit = kit.map((k) => k.code);
      item.kitCount = kit.length;
    }
    for (const it of [item, ...kit]) {
      if (!it.type || it.assetId === null) continue;
      if (CATALOG_BY_REF.has(`${it.type}:${it.assetId}`)) {
        issues.push(`asset id ${it.type}:${it.assetId} is already used`);
        continue;
      }
      const held = await this.assets.refHolder(it.type, it.assetId);
      if (held.exists && held.itemCode !== it.code) {
        issues.push(
          `asset id ${it.type}:${it.assetId} is taken in the database${held.itemCode ? ` by ${held.itemCode}` : ''}`,
        );
      }
    }
    const checks = checkItem(item, { isNew: true });
    return {
      item,
      kit,
      releaseAt,
      issues: [...issues, ...checks.issues],
      warnings: checks.warnings,
    };
  }

  async create(body: CreateBody, actor: CatalogActor) {
    const { item, kit, releaseAt, issues } = await this.draftNew(body);
    if (issues.length) throw invalid(issues);
    await this.repo.insertCreated(
      item.code,
      fieldsOf(item),
      body.lifecycle,
      releaseAt,
      actor.actorId,
    );
    for (const k of kit) {
      await this.repo.insertCreated(
        k.code,
        fieldsOf(k),
        body.lifecycle,
        null,
        actor.actorId,
      );
    }
    await this.live.changed();
    await this.mirror([item.code, ...kit.map((k) => k.code)]);
    await this.audit.record({
      target: `catalog:${item.code}`,
      before: null,
      after: { ...item, lifecycle: body.lifecycle, releaseAt, kit: item.kit },
      reason: body.reason ?? null,
    });
    return { data: await this.detail(item.code) };
  }

  // ---------------------------------------------------------------- edit

  private plan(
    item: CatalogItem,
    body: EditBody,
    now: Date,
    current: CatalogLifecycle,
    redrops: readonly RedropRow[] = [],
  ) {
    const sent = ALL_KEYS.filter(
      (k) => (body as Record<string, unknown>)[k] !== undefined,
    );
    if (!sent.length) throw invalid(['nothing to change']);
    const scope = editScope(item);
    const allowed: readonly EditKey[] =
      scope === 'all' ? ALL_KEYS : scope === 'text' ? TEXT_KEYS : [];
    const refused = sent.filter((k) => !allowed.includes(k));
    if (refused.length) {
      throw new BadRequestException({
        code: CATALOG_READ_ONLY,
        message:
          scope === 'none'
            ? `${item.code} comes from the GDD and is read only here`
            : `${item.code} is never sold: only its name, description and art change here`,
        fields: refused,
      });
    }
    const issues: string[] = [];
    if (body.name !== undefined) {
      const n = nameIssue(body.name);
      if (n) issues.push(n);
    }
    if (
      item.type === AssetType.CAR_SKIN &&
      body.rarity !== undefined &&
      body.rarity !== (item.rarity as string | null)
    ) {
      issues.push("a car's rarity sets its kit: add a new car instead");
    }
    const target: CatalogLifecycle = body.lifecycle ?? current;
    const move = lifecycleMoveIssue(current, target);
    if (move) issues.push(move);
    // BF33 · Store Design #13: Archived → Live only through an open Re-Drop.
    const relist = relistIssue(item.code, current, target, redrops, now);
    if (relist) {
      throw new BadRequestException({
        code: CATALOG_REDROP_ONLY,
        message: relist,
        issues: [relist],
        redrop: redropFor(item.code, redrops, now),
      });
    }

    let releaseAt: Date | null | undefined =
      body.releaseAt === undefined
        ? undefined
        : body.releaseAt === null
          ? null
          : new Date(body.releaseAt);
    if (target === 'scheduled' && releaseAt && releaseAt <= now) {
      issues.push('a Scheduled release date is in the future');
    }
    if (target === 'live' && releaseAt && releaseAt > now) {
      issues.push(
        'a Live item is released now: pick Scheduled for a later date',
      );
    }
    // A new item going Live with no date and no drop is released now.
    if (
      !seedItem(item.code) &&
      target === 'live' &&
      current !== 'live' &&
      current !== 'archived' &&
      releaseAt === undefined &&
      !item.releaseAt
    ) {
      releaseAt = now;
    }

    const before = pricePoint(item);
    const wanted: PricePoint = {
      priceRc: body.priceRc !== undefined ? body.priceRc : item.priceRc,
      priceRg: body.priceRg !== undefined ? body.priceRg : item.priceRg,
      rarity: body.rarity !== undefined ? body.rarity : item.rarity,
    };
    const candidate = withRoyalLimited({
      ...item,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined
        ? { description: body.description }
        : {}),
      ...(body.art !== undefined ? { art: body.art } : {}),
      priceRc: wanted.priceRc,
      priceRg: wanted.priceRg,
      rarity: wanted.rarity as AssetRarity | null,
    });
    const price = priceChecks(candidate);
    issues.push(...price.issues);
    const signOff = needsSignOff(current, before, wanted);
    return {
      issues: [...new Set(issues)],
      warnings: price.warnings,
      candidate,
      before,
      wanted,
      target,
      releaseAt,
      signOff,
      priceChanged: !samePrice(before, wanted),
      lifecycleSent: body.lifecycle !== undefined,
    };
  }

  async edit(code: string, body: EditBody, actor: CatalogActor) {
    const item = catalogItem(code);
    if (!item) throw new NotFoundException(`Unknown item id ${code}`);
    const cal = await this.calendar();
    const current = this.lifecycle(item, cal);
    const p = this.plan(item, body, cal.now, current, cal.redrops);
    if (p.issues.length) throw invalid(p.issues);
    if (p.signOff && !body.reason) {
      throw new BadRequestException({
        code: CATALOG_REASON_REQUIRED,
        message: 'A price change on a live item needs a reason (ADM-15c)',
      });
    }

    const row = await this.repo.row(code);
    const rev = row?.rev ?? 0;
    if (body.rev !== rev) {
      throw new ConflictException({
        code: 'CATALOG_STALE',
        message: `${code} was changed by someone else: reload and try again`,
      });
    }

    // What publishes now: everything but a price that waits for sign-off.
    const applied: CatalogItem = p.signOff
      ? withRoyalLimited({
          ...p.candidate,
          priceRc: p.before.priceRc,
          priceRg: p.before.priceRg,
          rarity: p.before.rarity as AssetRarity | null,
        })
      : p.candidate;
    const seed = seedItem(code);
    const storedLifecycle: CatalogLifecycle | null = !p.lifecycleSent
      ? ((row?.lifecycle as CatalogLifecycle | null) ?? null)
      : seed && p.target === 'live'
        ? null
        : p.target;
    const fields = seed ? seedDiff(seed, applied) : fieldsOf(applied);
    const releaseAt =
      p.releaseAt === undefined ? (row?.releaseAt ?? null) : p.releaseAt;
    const changesRow =
      JSON.stringify(fields) !== JSON.stringify(row?.fields ?? {}) ||
      storedLifecycle !== ((row?.lifecycle as string | null) ?? null) ||
      (releaseAt?.getTime() ?? null) !==
        (row?.releaseAt ? new Date(row.releaseAt).getTime() : null);

    if (changesRow) {
      await this.repo.writeRow(
        code,
        rev,
        {
          fields,
          lifecycle: storedLifecycle,
          releaseAt,
          ...(seed ? {} : { created: true }),
        },
        actor.actorId,
      );
      // A new car's kit follows its lifecycle (a draft car's kit stays hidden).
      if (!seed && p.lifecycleSent) {
        for (const k of item.kit ?? []) {
          const kr = await this.repo.row(k);
          if (kr && kr.lifecycle !== storedLifecycle) {
            await this.repo.writeRow(
              k,
              kr.rev,
              { lifecycle: storedLifecycle },
              actor.actorId,
            );
          }
        }
      }
    }

    let request: CatalogPriceChangeLean | null = null;
    if (p.signOff) {
      request = await this.repo.createChange({
        code,
        from: p.before,
        to: p.wanted,
        reason: body.reason!,
        requestedBy: actor.actorId,
        requestedRole: actor.role,
      });
      await this.repo.supersedeOpen(code, request._id);
    }

    if (changesRow) {
      await this.live.changed();
      await this.mirror([code]);
    }
    await this.audit.record({
      target: `catalog:${code}`,
      before: { ...pricePoint(item), name: item.name, lifecycle: current },
      after: {
        ...pricePoint(applied),
        name: applied.name,
        lifecycle: p.target,
        ...(request
          ? { priceChangeRequest: String(request._id), wanted: p.wanted }
          : {}),
      },
      reason: body.reason ?? null,
    });
    return {
      data: await this.detail(code),
      priceChange: request ? this.changeView(request) : null,
    };
  }

  /** ADM-15b Checks panel (nothing written). */
  async check(body: CheckBody) {
    if (body.mode === 'create') {
      const { mode, ...create } = body;
      void mode;
      const d = await this.draftNew(create);
      return {
        data: {
          code: d.item.code,
          assetId: d.item.assetId,
          idOk: true,
          issues: d.issues,
          warnings: d.warnings,
          artAttached: !!d.item.art,
          signOff: false,
          band: this.bandOf(d.item),
          kit: d.kit.map((k) => ({ code: k.code, name: k.name })),
        },
      };
    }
    const item = catalogItem(body.code);
    if (!item) throw new NotFoundException(`Unknown item id ${body.code}`);
    const cal = await this.calendar();
    const current = this.lifecycle(item, cal);
    const { mode, code, ...edit } = body;
    void mode;
    void code;
    let p: ReturnType<CatalogAdminService['plan']>;
    try {
      p = this.plan(item, edit, cal.now, current, cal.redrops);
    } catch (err) {
      if (err instanceof BadRequestException) {
        const res = err.getResponse() as { message?: string };
        return {
          data: {
            code: item.code,
            assetId: item.assetId,
            idOk: true,
            issues: [res.message ?? 'refused'],
            warnings: [],
            // SX-76: an art key, or a seed item's asset id art in the build.
            artAttached: !!item.art || item.assetId != null,
            signOff: false,
            band: this.bandOf(item),
            kit: [],
          },
        };
      }
      throw err;
    }
    return {
      data: {
        code: item.code,
        assetId: item.assetId,
        idOk: true,
        issues: p.issues,
        warnings: p.warnings,
        // SX-76: an art key, or a seed item's asset id art in the build.
        artAttached: !!item.art || item.assetId != null,
        signOff: p.signOff,
        band: this.bandOf(p.candidate),
        kit: [],
      },
    };
  }

  // ---------------------------------------------------------------- sign-off

  changeView(ch: CatalogPriceChangeLean) {
    const item = catalogItem(ch.code);
    const candidate = item
      ? withRoyalLimited({
          ...item,
          priceRc: ch.to.priceRc,
          priceRg: ch.to.priceRg,
          rarity: ch.to.rarity as AssetRarity | null,
        })
      : null;
    const inside = candidate
      ? priceChecks(candidate).issues.length === 0
      : false;
    return {
      id: String(ch._id),
      code: ch.code,
      name: item?.name ?? ch.code,
      from: ch.from,
      to: ch.to,
      band: `${ch.to.rarity ?? '-'} · ${inside ? 'inside' : 'outside'}`,
      inside,
      reason: ch.reason,
      status: ch.status,
      requestedBy: ch.requestedBy ? String(ch.requestedBy) : null,
      requestedRole: ch.requestedRole ?? null,
      requestedAt: ch.createdAt ?? null,
      decidedBy: ch.decidedBy ? String(ch.decidedBy) : null,
      decidedAt: ch.decidedAt ?? null,
      decisionReason: ch.decisionReason ?? null,
      effectiveAt: ch.effectiveAt ?? null,
      waitDealId: ch.waitDealId ?? null,
      appliedAt: ch.appliedAt ?? null,
    };
  }

  async listChanges(q: ChangesQuery) {
    const statuses = (q.status ?? '')
      .split(',')
      .filter(Boolean)
      .filter((s): s is CatalogPriceChangeStatus =>
        (Object.values(CatalogPriceChangeStatus) as string[]).includes(s),
      );
    const { rows, total } = await this.repo.listChanges(
      { status: statuses, code: q.code },
      { limit: q.limit, skip: (q.page - 1) * q.limit },
    );
    return { data: rows.map((ch) => this.changeView(ch)), total };
  }

  /** Live deals on catalog items now (store clock): Daily Deal, Seasonal Sale. */
  private async liveDeals(): Promise<
    Map<string, { id: string; endsAt: Date }>
  > {
    const ctx = await this.store.context();
    const out = new Map<string, { id: string; endsAt: Date }>();
    for (const [code, deal] of ctx.deals) {
      if (deal.endsAt.getTime() > ctx.now.getTime()) {
        out.set(code, { id: deal.id, endsAt: deal.endsAt });
      }
    }
    return out;
  }

  /**
   * Bilkesh's sign-off (LEAD only: BF61, Lobby Config #11, ADMIN no longer),
   * by someone other than the requester.
   */
  async approve(id: string, actor: CatalogActor, reason?: string) {
    if (actor.role !== UserRole.LEAD) {
      throw new ForbiddenException({
        code: CATALOG_NOT_APPROVER,
        message:
          'Only Bilkesh (Live Ops manager, LEAD) signs off price changes',
      });
    }
    const ch = await this.repo.change(id);
    if (!ch) throw new NotFoundException('Unknown price change');
    if (ch.status !== CatalogPriceChangeStatus.WAITING) {
      throw new ConflictException({
        code: CATALOG_NOT_WAITING,
        message: `This price change is ${ch.status}`,
      });
    }
    if (
      ch.requestedBy &&
      actor.actorId &&
      String(ch.requestedBy) === actor.actorId
    ) {
      throw new ForbiddenException({
        code: CATALOG_SAME_PERSON,
        message: 'A price change needs a second person to sign it off',
      });
    }
    const item = catalogItem(ch.code);
    if (!item) throw new NotFoundException(`Unknown item id ${ch.code}`);
    if (!samePrice(pricePoint(item), ch.from)) {
      await this.repo.transition(ch._id, CatalogPriceChangeStatus.WAITING, {
        status: CatalogPriceChangeStatus.SUPERSEDED,
      });
      throw new ConflictException({
        code: 'CATALOG_STALE',
        message: `${ch.code}'s price moved since this request: ask for a new one`,
      });
    }
    const issues = priceChecks(
      withRoyalLimited({
        ...item,
        priceRc: ch.to.priceRc,
        priceRg: ch.to.priceRg,
        rarity: ch.to.rarity as AssetRarity | null,
      }),
    ).issues;
    if (issues.length) throw invalid(issues);

    const deal = (await this.liveDeals()).get(ch.code) ?? null;
    const claimed = await this.repo.transition(
      ch._id,
      CatalogPriceChangeStatus.WAITING,
      {
        status: CatalogPriceChangeStatus.APPROVED,
        decidedBy: oidOf(actor.actorId),
        decidedRole: actor.role,
        decidedAt: new Date(),
        decisionReason: reason ?? null,
        effectiveAt: deal ? deal.endsAt : this.clock.now(),
        waitDealId: deal?.id ?? null,
      },
    );
    if (!claimed) {
      throw new ConflictException({
        code: CATALOG_NOT_WAITING,
        message: 'This price change was decided already',
      });
    }
    await this.audit.record({
      target: `catalog:${ch.code}:price`,
      before: ch.from,
      after: { ...ch.to, signedOff: true, waitsForDeal: deal?.id ?? null },
      reason: reason ?? ch.reason,
    });
    const done = deal ? claimed : await this.applyChange(claimed, actor);
    return { data: this.changeView(done ?? claimed) };
  }

  async reject(id: string, actor: CatalogActor, reason: string) {
    if (actor.role !== UserRole.LEAD) {
      throw new ForbiddenException({
        code: CATALOG_NOT_APPROVER,
        message: 'Only Bilkesh (Live Ops manager, LEAD) decides price changes',
      });
    }
    const ch = await this.repo.change(id);
    if (!ch) throw new NotFoundException('Unknown price change');
    const set = {
      status: CatalogPriceChangeStatus.REJECTED,
      decidedBy: oidOf(actor.actorId),
      decidedRole: actor.role,
      decidedAt: new Date(),
      decisionReason: reason,
    };
    const done =
      (await this.repo.transition(
        ch._id,
        CatalogPriceChangeStatus.WAITING,
        set,
      )) ??
      (await this.repo.transition(
        ch._id,
        CatalogPriceChangeStatus.APPROVED,
        set,
      ));
    if (!done) {
      throw new ConflictException({
        code: CATALOG_NOT_WAITING,
        message: `This price change is ${ch.status}`,
      });
    }
    await this.audit.record({
      target: `catalog:${ch.code}:price`,
      before: ch.to,
      after: { rejected: true },
      reason,
    });
    return { data: this.changeView(done) };
  }

  /**
   * Puts a signed-off price into the catalog once (APPROVED → APPLIED is the
   * claim, so two replicas never both apply). The item's own price must still
   * be the one the request started from; else it is superseded.
   */
  async applyChange(
    ch: CatalogPriceChangeLean,
    actor: CatalogActor | null,
  ): Promise<CatalogPriceChangeLean | null> {
    const item = catalogItem(ch.code);
    if (!item || !samePrice(pricePoint(item), ch.from)) {
      return this.repo.transition(ch._id, CatalogPriceChangeStatus.APPROVED, {
        status: CatalogPriceChangeStatus.SUPERSEDED,
      });
    }
    const claimed = await this.repo.transition(
      ch._id,
      CatalogPriceChangeStatus.APPROVED,
      { status: CatalogPriceChangeStatus.APPLIED, appliedAt: new Date() },
    );
    if (!claimed) return null;
    try {
      const next = withRoyalLimited({
        ...item,
        priceRc: ch.to.priceRc,
        priceRg: ch.to.priceRg,
        rarity: ch.to.rarity as AssetRarity | null,
      });
      const seed = seedItem(ch.code);
      const row: CatalogItemRowLean | null = await this.repo.row(ch.code);
      await this.repo.writeRow(
        ch.code,
        row?.rev ?? 0,
        { fields: seed ? seedDiff(seed, next) : fieldsOf(next) },
        actor?.actorId ?? null,
      );
    } catch (err) {
      await this.repo.transition(ch._id, CatalogPriceChangeStatus.APPLIED, {
        status: CatalogPriceChangeStatus.APPROVED,
        appliedAt: null,
      });
      throw err;
    }
    await this.live.changed();
    await this.mirror([ch.code]);
    await this.audit.record({
      target: `catalog:${ch.code}`,
      before: ch.from,
      after: ch.to,
      reason: `ADM-15c price change applied (${String(ch._id)})`,
    });
    return claimed;
  }

  /** Minute job: signed-off changes whose deal has ended go into the catalog. */
  async applyDue(): Promise<number> {
    const now = this.clock.now();
    const due = await this.repo.dueApproved(now);
    if (!due.length) return 0;
    const deals = await this.liveDeals();
    let applied = 0;
    for (const ch of due) {
      const deal = deals.get(ch.code);
      if (deal) {
        // A new deal started on the item: wait for that one too.
        await this.repo.transition(ch._id, CatalogPriceChangeStatus.APPROVED, {
          effectiveAt: deal.endsAt,
          waitDealId: deal.id,
        });
        continue;
      }
      try {
        if (await this.applyChange(ch, null)) applied += 1;
      } catch (err) {
        this.logger.error(
          `Price change ${String(ch._id)} (${ch.code}) not applied: ${String(err)}`,
        );
      }
    }
    return applied;
  }

  /** Keeps the assetData mirror rows in step (not authoritative: logged on failure). */
  private async mirror(codes: string[]): Promise<void> {
    for (const code of codes) {
      const item = catalogItem(code);
      if (!item) continue;
      try {
        await this.assets.syncCatalogMirror(item);
      } catch (err) {
        this.logger.error(
          `assetData mirror for ${code} failed: ${String(err)}`,
        );
      }
    }
  }
}
