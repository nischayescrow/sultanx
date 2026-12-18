import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { FIELD_BY_TYPE } from '../player-inventory/inventory.fields';
import { RedisService } from '../redis/redis.service';
import { GameDataTrxnRepository } from './repositories/game-data-transaction.repository';
import {
  CreateGameDataTrxnDto,
  GameDataTrxnCreatePayload,
} from './dto/game-data-transaction.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  GameDataTrxn,
  GameDataTrxnType,
} from './schemas/game-data-transaction.schema';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { CarConfigService } from '../car-config/car-config.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { UserService } from '../user/user.service';
import { AssetDataService } from '../assetData/assetData.service';
import {
  STARTER_CARS,
  STARTER_LOADOUT_CODES,
} from '../player-inventory/starter-loadout';
import {
  catalogItemByRef,
  packPhotosOf,
  defaultPlateRow,
  virtualAssetRow,
} from '../catalog/catalog.data';
import { kitItemsOf } from '../car-config/utils/kit-loadout.util';

import { Types } from 'mongoose';

/** Inventory ownership source for a grant (M15 ownership record). */
export function ownershipSource(payload: GameDataTrxnCreatePayload): string {
  if (payload.grantSource) return payload.grantSource;
  switch (payload.source) {
    case GameDataSource.STORE_SYSTEM:
      return 'store';
    case GameDataSource.DEFAULT_SYSTEM:
      return 'default';
    default:
      return 'reward';
  }
}

/** Owned once (inventory list or sticker), so giving it again adds nothing. */
function isOwnedItem(payload: GameDataTrxnCreatePayload): boolean {
  return (
    !payload.isConsumable &&
    (payload.transactionType ?? GameDataTrxnType.CREDIT) ===
      GameDataTrxnType.CREDIT &&
    (payload.assetType === AssetType.STICKER ||
      FIELD_BY_TYPE.has(payload.assetType))
  );
}

@Injectable()
export class GameDataTrxnService {
  private readonly logger = new Logger(GameDataTrxnService.name);

  constructor(
    private readonly gameDataTrxnRepo: GameDataTrxnRepository,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInvService: PlayerInventoryService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => CarConfigService))
    private readonly carConfigService: CarConfigService,
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /** Loads an audit transaction row with optional Redis cache. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameDataTrxn>> {
    try {
      if (!projection && id && Types.ObjectId.isValid(id)) {
        const getDataFromRedis = await this.redisService.get(
          `gameDataTrxn:${id}`,
        );

        if (getDataFromRedis) {
          return JSON.parse(getDataFromRedis) as MongoEntity<GameDataTrxn>;
        }
      }

      const findDoc = await this.gameDataTrxnRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`gameDataTrxn:${id}`, findDoc);
      }

      return findDoc;
    } catch (error) {
      this.logger.error(`findById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /**
   * Records a credit/debit row then applies inventory/wallet grants.
   * Used by mission claim (payload usually has no pre-allocated `_id`).
   * If grant fails, the audit row is removed so a retry can run cleanly.
   */
  async create(createGameDataTrxnDto: GameDataTrxnCreatePayload) {
    const created = await this.gameDataTrxnRepo.create(createGameDataTrxnDto);
    const createdId = String(created.id ?? created._id);

    try {
      await this.applyGrantEffects([createGameDataTrxnDto]);
      return created;
    } catch (error) {
      await this.gameDataTrxnRepo
        .deleteById(createdId)
        .catch((rollbackError) => {
          this.logger.error(
            `create rollback failed id=${createdId}: ${rollbackError}`,
          );
        });
      this.logger.error(`create failed id=${createdId}: ${error}`);
      throw error;
    }
  }

  /**
   * Audit-only insert. Does not grant inventory.
   * Safe after `grantInventoryCredits` which already inserts when `_id` is present.
   */
  async createAuditOnlyMany(trxns: GameDataTrxnCreatePayload[]) {
    for (const trxn of trxns) {
      if (trxn._id) {
        const existing = await this.gameDataTrxnRepo.findDocumentById(trxn._id);
        if (existing) continue;
      }
      await this.gameDataTrxnRepo.createIfAbsent(trxn);
    }
    return { status: true };
  }

  /**
   * Grant owned inventory / wallet effects with double-credit protection.
   *
   * When payload has `_id`:
   * 1. Insert audit row first (`createIfAbsent`)
   * 2. If row already existed → skip (already granted on a prior success)
   * 3. Apply wallet/inventory effects
   * 4. If grant fails → delete inserted audit rows so retry can re-run
   *
   * Without `_id`: apply effects only (caller owns audit, e.g. legacy paths).
   *
   * `repair` (BF71): the caller knows an earlier attempt did not finish (its
   * reward row is still pending), e.g. the server stopped between steps 1 and
   * 3. An item whose audit row is there is then given again; that adds nothing
   * when the player has it. Never XP or a consumable.
   */
  async grantInventoryCredits(
    payloads: GameDataTrxnCreatePayload[],
    opts: { repair?: boolean } = {},
  ): Promise<void> {
    if (!payloads.length) return;

    const toGrant: GameDataTrxnCreatePayload[] = [];
    const insertedIds: string[] = [];

    for (const payload of payloads) {
      if (payload._id) {
        const inserted = await this.gameDataTrxnRepo.createIfAbsent(payload);
        if (!inserted) {
          // Audit already present → prior successful grant; skip to avoid double credit.
          if (opts.repair && isOwnedItem(payload)) toGrant.push(payload);
          continue;
        }
        insertedIds.push(String(payload._id));
      }

      toGrant.push(payload);
    }

    if (!toGrant.length) return;

    try {
      await this.applyGrantEffects(toGrant);
    } catch (error) {
      if (insertedIds.length) {
        await this.gameDataTrxnRepo
          .deleteByIds(insertedIds)
          .catch((rollbackError) => {
            this.logger.error(
              `grantInventoryCredits rollback failed ids=${insertedIds.join(',')}: ${rollbackError}`,
            );
          });
      }
      this.logger.error(`grantInventoryCredits failed: ${error}`);
      throw error;
    }
  }

  /**
   * Applies inventory / wallet / car-config side effects for the given payloads.
   *
   * BF71: each item is one conditional `$push`, never a rewrite of the whole
   * owned list, so a purchase made at the same moment is not lost and a repeat
   * adds nothing. A themed car arrives with its model, its full kit and the
   * kit installed, as a bought one does (Car Instance & Kit #5; Level Rewards
   * #4, Battle Pass #15).
   */
  private async applyGrantEffects(
    payloads: GameDataTrxnCreatePayload[],
  ): Promise<void> {
    if (!payloads.length) return;

    const userId = String(payloads[0].userId);
    // Throws when the account has no inventory: nothing is granted then.
    await this.playerInvService.findByUserIdMongoDoc(userId);

    const stickerCodes: { code: string; source: string }[] = [];
    let xp = 0;
    let itemsGiven = false;
    let carsGiven = false;
    const at = new Date();

    for (const payload of payloads) {
      const txType = payload.transactionType ?? GameDataTrxnType.CREDIT;
      const signedQty =
        txType === GameDataTrxnType.DEBIT
          ? -Math.abs(payload.quantity)
          : Math.abs(payload.quantity);
      const grantField = FIELD_BY_TYPE.get(payload.assetType);

      if (
        txType === GameDataTrxnType.CREDIT &&
        payload.assetType === AssetType.STICKER
      ) {
        // Stickers are owned by STK code (MF13 sticker inventory; M15).
        const code = catalogItemByRef(AssetType.STICKER, payload.assetId)?.code;
        if (code) stickerCodes.push({ code, source: ownershipSource(payload) });
        else
          this.logger.error(
            `STICKER_NOT_IN_CATALOG user=${userId} assetId=${payload.assetId}`,
          );
      } else if (txType === GameDataTrxnType.CREDIT && grantField) {
        // Ownership record: source + date acquired (Garage #5; M15).
        const source = ownershipSource(payload);
        let carAssetId: number | undefined;
        if (payload.assetType === AssetType.CAR_SKIN) {
          carAssetId = await this.assetDataService.getParentAssetId(
            AssetType.CAR_SKIN,
            payload.assetId,
          );
          if (carAssetId === undefined) {
            throw new BadRequestException(
              `Car skin ${payload.assetId} has no parent car!`,
            );
          }
        }

        itemsGiven = true;
        if (carAssetId !== undefined) {
          carsGiven = true;
          const car = catalogItemByRef(AssetType.CAR_SKIN, payload.assetId);
          if (car?.kit?.length) {
            await this.playerInvService.giveCarKit(userId, car, carAssetId, at);
          } else {
            await this.carConfigService.create({
              userId,
              carAssetId,
              skinAssetId: payload.assetId,
            });
          }
          await this.playerInvService.giveOwned(
            userId,
            'ownCars',
            carAssetId,
            source,
            at,
          );
        }
        // BF70 · TC-304: a photo pack brings its photos (before the pack, so a
        // grant that stopped halfway is seen as not given yet).
        for (const photo of packPhotosOf(payload.assetType, payload.assetId)) {
          await this.playerInvService.giveOwned(
            userId,
            grantField.own,
            photo,
            source,
            at,
          );
        }
        // The item itself goes last: a player who owns the car has all of it,
        // so a grant that stopped halfway is seen as not given yet.
        await this.playerInvService.giveOwned(
          userId,
          grantField.own,
          payload.assetId,
          source,
          at,
        );
      } else if (payload.assetType === AssetType.CURRENCY) {
        // Currency moves only through the ledger (WalletService.grant); a
        // currency reward row is never written to the user document (M08).
        this.logger.error(
          `CURRENCY_OUTSIDE_LEDGER refused user=${userId} type=${payload.currencyType ?? '-'} qty=${signedQty} audit=${payload._id ?? '-'}`,
        );
      } else if (payload.assetType === AssetType.XP) {
        xp += signedQty;
      }
    }

    const writes: Promise<unknown>[] = [];
    if (stickerCodes.length) {
      writes.push(
        this.playerInvService.grantStickers(userId, stickerCodes, at),
      );
    }

    // Legacy XP rows; totalXp clamps at the Level 50 total (M08 B3).
    if (xp !== 0) {
      writes.push(this.userService.incrementWallet(userId, { totalXp: xp }));
    }

    if (writes.length) {
      await Promise.all(writes);
    }

    // The raw pushes above bypass the caches the Garage and the race read.
    if (itemsGiven) await this.playerInvService.refreshCaches(userId);
    if (carsGiven) await this.carConfigService.refreshUserCache(userId);
  }

  /** Removes all transaction history for a user (account cleanup). */
  async deleteByUserId(userId: string) {
    try {
      await this.gameDataTrxnRepo.deleteByUserId(userId);

      return { status: true };
    } catch (error) {
      this.logger.error(`deleteByUserId failed userId=${userId}: ${error}`);
      throw error;
    }
  }

  /**
   * Seeds audit rows for the starter assets (BF9 §39: starter list + starter
   * car kit + default plate) without re-granting inventory.
   * Idempotent: skips when the user already has any DEFAULT_SYSTEM rows.
   * Uses a short Redis lock so concurrent queue retries cannot double-insert.
   */
  async createDefaultAstTrxns(userId: string) {
    const lockKey = `gameDataTrxn:defaultSeed:${userId}`;
    const lockToken = `${Date.now()}:${Math.random().toString(36).slice(2)}`;
    const lockTtlMs = 60_000;

    try {
      const alreadySeeded = await this.gameDataTrxnRepo.existsByUserIdAndSource(
        userId,
        GameDataSource.DEFAULT_SYSTEM,
      );

      if (alreadySeeded) {
        this.logger.log(
          `createDefaultAstTrxns skipped userId=${userId} (already seeded)`,
        );
        return { status: true };
      }

      const locked = await this.redisService.tryLock(
        lockKey,
        lockToken,
        lockTtlMs,
      );

      if (!locked) {
        this.logger.log(
          `createDefaultAstTrxns skipped userId=${userId} (seed in progress)`,
        );
        return { status: true };
      }

      try {
        // Re-check under lock in case another worker finished between exists and lock.
        const seededUnderLock =
          await this.gameDataTrxnRepo.existsByUserIdAndSource(
            userId,
            GameDataSource.DEFAULT_SYSTEM,
          );

        if (seededUnderLock) {
          this.logger.log(
            `createDefaultAstTrxns skipped userId=${userId} (already seeded under lock)`,
          );
          return { status: true };
        }

        // BF9 §39: the default set is the starter list only (Garage ›
        // Starter Loadout "Default set rule"), plus the starter car's kit
        // (CAR-001-K1 / K2, kit-only items with inactive asset rows) and the
        // shared default plate 4235. The live-ops default set is not granted.
        const starterRows = await this.assetDataService.findActiveByItemCodes(
          STARTER_LOADOUT_CODES,
        );
        for (const car of STARTER_CARS) {
          for (const kit of kitItemsOf(car)) {
            const row = virtualAssetRow(kit);
            if (row) starterRows.push(row);
          }
        }
        starterRows.push(defaultPlateRow());

        await Promise.all(
          starterRows.map((row) =>
            this.gameDataTrxnRepo.create({
              userId,
              source: GameDataSource.DEFAULT_SYSTEM,
              assetName: row.assetName,
              assetType: row.assetType,
              assetId: row.assetId,
              ...(row.description ? { assetDescription: row.description } : {}),
              ...(row.rarity !== undefined ? { rarity: row.rarity } : {}),
              quantity: 1,
              transactionType: GameDataTrxnType.CREDIT,
              isConsumable: false,
              isTradable: false,
            }),
          ),
        );

        return { status: true };
      } finally {
        await this.redisService.unlock(lockKey, lockToken);
      }
    } catch (error) {
      this.logger.error(
        `createDefaultAstTrxns failed userId=${userId}: ${error}`,
      );
      throw error;
    }
  }
}
