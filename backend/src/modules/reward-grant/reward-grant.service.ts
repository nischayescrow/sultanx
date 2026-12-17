import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import type { MongoEntity } from '@/types/common.type';
import { WalletService } from '../wallet/wallet.service';
import { LedgerAsset, WalletSource } from '../wallet/types/wallet.type';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetData, AssetType } from '../assetData/schemas/assetData.schema';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import type { GameDataTrxnCreatePayload } from '../game-data-transaction/dto/game-data-transaction.dto';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { FIELD_BY_TYPE } from '../player-inventory/inventory.fields';
import { catalogItemByRef } from '../catalog/catalog.data';
import { RenameCardStack } from '../rename-card/rename-card-stack.service';
import { RenameCardSource } from '../rename-card/schemas/rename-card-credit.schema';
import type { PlayerAsset } from '../player-inventory/schema/player-inventory.schema';
import { TIMED_SOURCES } from '../store/front/store-views';
import {
  isCarWithoutModel,
  NOT_AN_ITEM,
  RENAME_CARD_PREFIX,
} from './reward-item.rules';
import {
  RewardGrantRepository,
  type RewardGrantRow,
  type RewardSeasonRunRow,
} from './repositories/reward-grant.repository';
import {
  RewardGrantItemStatus,
  RewardGrantKind,
  RewardGrantStatus,
} from './schemas/reward-grant.schema';

/** A catalog row to grant, when the GDD item id has none yet (legacy catalog). */
export type RewardGrantFallback = () => Promise<MongoEntity<AssetData> | null>;

export type RewardGrantSpec = {
  userId: string;
  kind: RewardGrantKind;
  /** Unique per payout; also the ledger idempotency key. */
  grantKey: string;
  /** RC through the ledger (× Prosperity Index for milestone/mission sources). */
  rc?: {
    base: number;
    source: WalletSource;
    referenceType: string;
    /**
     * Income lines that make up `base` (Tycoon #13): the index is applied to
     * each line, rounded down. Ignored when they do not add up to the stored
     * base (a replay), which then pays as one line.
     */
    lines?: number[];
  } | null;
  /**
   * One item through inventory; an item the player owns is not granted again,
   * except a consumable (Rename Card), which stacks.
   */
  item?: {
    itemCode: string;
    fallback?: RewardGrantFallback;
    consumable?: boolean;
  } | null;
  meta?: Record<string, unknown>;
};

export type RewardGrantResult = {
  grantId: string;
  grantKey: string;
  kind: RewardGrantKind;
  /** False when this key was already paid (or is being paid) by an earlier call. */
  created: boolean;
  rc: {
    base: number;
    granted: number | null;
    transactionId: string | null;
  } | null;
  item: {
    itemCode: string;
    status: RewardGrantItemStatus;
    assetType: string | null;
    assetId: number | null;
  } | null;
};

/**
 * Shared payout for the MF5 reward services (achievement tiers, rank
 * promotion RC, rank-up items, season trails, mission RC).
 *
 * The grant row is written first under its unique `grantKey`; the RC uses the
 * same key on the ledger and the item uses the row id as its inventory audit
 * id, so concurrent or repeated calls pay once. Currency moves only through
 * `WalletService.grant` (ledger policy: RC is earned only).
 */
@Injectable()
export class RewardGrantService {
  private readonly logger = new Logger(RewardGrantService.name);

  constructor(
    private readonly repo: RewardGrantRepository,
    private readonly wallet: WalletService,
    private readonly assetData: AssetDataService,
    private readonly gameDataTrxn: GameDataTrxnService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly inventory: PlayerInventoryService,
    @Optional() private readonly renameCards?: RenameCardStack,
  ) {}

  async grant(spec: RewardGrantSpec): Promise<RewardGrantResult> {
    const rcBase = spec.rc && spec.rc.base > 0 ? spec.rc.base : null;
    const { row: inserted, inserted: created } = await this.repo.insertPending({
      userId: spec.userId,
      kind: spec.kind,
      grantKey: spec.grantKey,
      rcBase,
      itemCode: spec.item?.itemCode ?? null,
      meta: spec.meta ?? {},
    });
    let row = inserted;
    if (row.status === RewardGrantStatus.COMPLETE) {
      return this.toResult(row, created);
    }

    if (row.rc && spec.rc && !row.rc.transactionId) {
      const base = row.rc.base;
      const lines = spec.rc.lines
        ? spec.rc.lines.reduce((sum, l) => sum + l, 0) === base
          ? spec.rc.lines
          : [base]
        : undefined;
      const paid = await this.wallet.grant({
        userId: spec.userId,
        asset: LedgerAsset.RC,
        amount: row.rc.base,
        source: spec.rc.source,
        idempotencyKey: row.grantKey,
        referenceType: spec.rc.referenceType,
        referenceId: String(row._id),
        meta: { kind: row.kind, ...row.meta },
        ...(lines ? { lines } : {}),
      });
      const rc = {
        base: row.rc.base,
        granted: paid.granted,
        prosperityIndex: paid.prosperityIndex,
        transactionId: paid.transactionId,
      };
      await this.repo.setRc(row._id, rc);
      row = { ...row, rc };
    }

    if (row.item && row.item.status === RewardGrantItemStatus.PENDING) {
      const item = await this.grantItem(
        row,
        spec.item?.fallback,
        spec.item?.consumable ?? false,
        !created,
      );
      await this.repo.setItem(row._id, item);
      row = { ...row, item };
    }

    const done = await this.repo.complete(row._id);
    return this.toResult(done ?? row, created);
  }

  /** The player's grant rows (newest last), e.g. for the admin player record. */
  async listForUser(
    userId: string,
    kind?: RewardGrantKind,
  ): Promise<RewardGrantRow[]> {
    return this.repo.findByUser(userId, kind);
  }

  /** How many items of this id prefix the player was granted (or is owed by the catalog backfill). */
  async countItems(userId: string, itemPrefix: string): Promise<number> {
    return this.repo.countItems(userId, itemPrefix);
  }

  /**
   * Account deletion (Maulik 9, Kanak 2026-11-18): grant rows are the Captain's
   * item history, so they go. Purchases and RC/RG stay in the wallet ledger
   * without identity (Legal Rule 3).
   */
  deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    return this.repo.deleteByUserId(userId);
  }

  async findByKey(grantKey: string): Promise<RewardGrantRow | null> {
    return this.repo.findByKey(grantKey);
  }

  /** Grant rows a data migration (`meta.rewrite` tag) left for the normal grant path to finish. */
  async findRewrittenPending(
    kind: RewardGrantKind,
    rewrite: string,
    limit = 100,
  ): Promise<RewardGrantRow[]> {
    return this.repo.findRewrittenPending(kind, rewrite, limit);
  }

  /** Players per (achievement, tier) granted so far. */
  async countAchievementTiers() {
    return this.repo.countAchievementTiers();
  }

  /** The season-end trail run of a season, or null before it started. */
  async findSeasonRun(seasonId: number): Promise<RewardSeasonRunRow | null> {
    return this.repo.findRun(seasonId);
  }

  async startSeasonRun(seasonId: number): Promise<RewardSeasonRunRow> {
    return this.repo.startRun(seasonId);
  }

  async finishSeasonRun(
    seasonId: number,
    counts: { eligible: number; granted: number; pendingCatalog: number },
    at: Date,
  ): Promise<RewardSeasonRunRow | null> {
    return this.repo.finishRun(seasonId, counts, at);
  }

  /**
   * BF71 (Level Rewards #14): gives the item a level now has to a Captain who
   * reached the level while it was a stand-in. The row moves from
   * `pending_catalog` to the new item first, so one caller does it and a
   * server stop in between is picked up again (`unfinishedHandOvers`). No RC:
   * the level-up paid it. Returns null when another caller has the row, or the
   * item can no longer be given (the row waits again).
   */
  async handOver(
    waiting: RewardGrantRow,
    itemCode: string,
    opts: { consumable?: boolean; at: Date },
  ): Promise<RewardGrantRow | null> {
    const started =
      waiting.item?.status === RewardGrantItemStatus.PENDING_CATALOG
        ? await this.repo.startHandOver(waiting._id, itemCode, opts.at)
        : waiting;
    if (!started?.item) return null;
    let row = started;
    if (row.item!.status === RewardGrantItemStatus.PENDING) {
      const item = await this.grantItem(
        row,
        undefined,
        opts.consumable ?? false,
        true,
      );
      if (
        item.status === RewardGrantItemStatus.PENDING_CATALOG ||
        (item.assetId === null && !item.itemCode.startsWith(RENAME_CARD_PREFIX))
      ) {
        await this.repo.cancelHandOver(row._id);
        return null;
      }
      await this.repo.setItem(row._id, item);
      row = { ...row, item };
    }
    await this.repo.complete(row._id);
    return row;
  }

  /** Level rows waiting for their item, of these levels: lowest level first. */
  findWaitingLevels(
    levels: readonly number[],
    limit: number,
  ): Promise<RewardGrantRow[]> {
    return this.repo.findWaitingLevels(levels, limit);
  }

  /** Hand-overs started before `before` and not finished (a server stop, an error). */
  unfinishedHandOvers(before: Date, limit: number): Promise<RewardGrantRow[]> {
    return this.repo.findUnfinishedHandOvers(before, limit);
  }

  /** The item and its message are with the Captain. */
  finishHandOver(id: RewardGrantRow['_id']): Promise<void> {
    return this.repo.finishHandOver(id);
  }

  /** A failed hand-over goes to the back of the queue. */
  postponeHandOver(id: RewardGrantRow['_id'], at: Date): Promise<void> {
    return this.repo.postponeHandOver(id, at);
  }

  private async grantItem(
    row: RewardGrantRow,
    fallback?: RewardGrantFallback,
    consumable = false,
    retry = false,
  ): Promise<NonNullable<RewardGrantRow['item']>> {
    const { itemCode } = row.item!;
    const userId = String(row.userId);
    if (itemCode.startsWith(RENAME_CARD_PREFIX) && this.renameCards) {
      // M21 (Maulik §40): a Rename Card (Level 12, Battle Pass, prizes) goes
      // on the RNC-001 stack with its audit row; the grant key makes a retry
      // add nothing.
      await this.renameCards.add({
        userId,
        qty: 1,
        source: RenameCardSource.REWARD,
        ref: `grant:${row.grantKey}`,
      });
      return {
        itemCode,
        status: RewardGrantItemStatus.GRANTED,
        assetType: null,
        assetId: null,
      };
    }
    let asset: MongoEntity<AssetData> | null =
      (await this.assetData.findActiveByItemCodes([itemCode]))[0] ??
      (fallback ? await fallback() : null);
    if (asset && NOT_AN_ITEM.has(asset.assetType)) {
      // A currency/XP catalog row is never an item: the GDD item stays owed.
      this.logger.error(
        `REWARD_ITEM_IS_CURRENCY key=${row.grantKey} item=${itemCode} type=${asset.assetType}`,
      );
      asset = null;
    }
    // A level's car without its model waits like any item that isn't ready
    // (Level Rewards #14); the other payouts retry from their own claim.
    if (
      asset &&
      row.kind === RewardGrantKind.LEVEL_UP &&
      isCarWithoutModel(asset)
    ) {
      asset = null;
    }

    if (!asset) {
      // Recorded for the M15 catalog backfill; one per item id per player
      // (consumables: one per grant).
      const owned =
        !consumable &&
        (await this.repo.hasItem(userId, itemCode, row.grantKey));
      return {
        itemCode,
        status: owned
          ? RewardGrantItemStatus.ALREADY_OWNED
          : RewardGrantItemStatus.PENDING_CATALOG,
        assetType: null,
        assetId: null,
      };
    }

    const resolved = {
      itemCode,
      assetType: asset.assetType,
      assetId: asset.assetId,
    };
    if (!consumable && (await this.owns(userId, asset))) {
      return { ...resolved, status: RewardGrantItemStatus.ALREADY_OWNED };
    }

    // The grant row id is the audit row id, so a retry never grants twice. On
    // a retry the audit row may be there without the item (the server stopped
    // in between): `repair` gives the item then.
    const payloads: GameDataTrxnCreatePayload[] = [
      {
        _id: String(row._id),
        userId,
        source: GameDataSource.REWARD_SYSTEM,
        assetName: asset.assetName,
        assetType: asset.assetType,
        assetId: asset.assetId,
        assetDescription: asset.description ?? undefined,
        rarity: asset.rarity,
        quantity: 1,
        transactionType: GameDataTrxnType.CREDIT,
        isConsumable: consumable,
        isTradable: false,
        // Ownership record source (M15): level_up, rank_item, season_trail …
        grantSource: row.kind,
      },
    ];
    await (retry
      ? this.gameDataTrxn.grantInventoryCredits(payloads, { repair: true })
      : this.gameDataTrxn.grantInventoryCredits(payloads));
    return { ...resolved, status: RewardGrantItemStatus.GRANTED };
  }

  private async owns(
    userId: string,
    asset: Pick<AssetData, 'assetType' | 'assetId'>,
  ): Promise<boolean> {
    const field = FIELD_BY_TYPE.get(asset.assetType);
    const sticker = asset.assetType === AssetType.STICKER;
    if (!field && !sticker) return false;
    try {
      const doc = (await this.inventory.findByUserIdMongoDoc(
        userId,
      )) as unknown as Record<string, PlayerAsset[] | undefined> & {
        stickerCodes?: string[];
      };
      if (sticker) {
        // Stickers are owned by STK code (M15).
        const code = catalogItemByRef(AssetType.STICKER, asset.assetId)?.code;
        return Boolean(code && doc?.stickerCodes?.includes(code));
      }
      // A car on a rental or Test Drive leaves again: not owned (Car Trial #9).
      return (doc?.[field!.own] ?? []).some(
        (a) =>
          a.assetId === asset.assetId &&
          !TIMED_SOURCES.includes(a.source ?? ''),
      );
    } catch (error) {
      // No inventory yet: nothing owned.
      this.logger.debug(`Inventory lookup for ${userId}: ${String(error)}`);
      return false;
    }
  }

  private toResult(row: RewardGrantRow, created: boolean): RewardGrantResult {
    return {
      grantId: String(row._id),
      grantKey: row.grantKey,
      kind: row.kind,
      created,
      rc: row.rc
        ? {
            base: row.rc.base,
            granted: row.rc.granted,
            transactionId: row.rc.transactionId,
          }
        : null,
      item: row.item
        ? {
            itemCode: row.item.itemCode,
            status: row.item.status,
            assetType: row.item.assetType ?? null,
            assetId: row.item.assetId ?? null,
          }
        : null,
    };
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's rows. */
  exportRows(userId: string): Promise<unknown[]> {
    return this.repo.findForExport(userId);
  }
}
