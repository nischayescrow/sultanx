import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { AnalyticsIdentityService } from '../analytics/analytics-identity.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { CATALOG, catalogItem } from '../catalog/catalog.data';
import type { CatalogItem } from '../catalog/catalog.data';
import type { AdminCreditBody } from '../wallet/dto/admin-credit.schema';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewSeasonScoreService } from '../crew-season-score/crew-season-score.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RewardGrantService } from '../reward-grant/reward-grant.service';
import { RewardGrantKind } from '../reward-grant/schemas/reward-grant.schema';
import { TestAccountLookup } from '../test-account/test-account.lookup';
import {
  isStaffRole,
  User,
  UserAccStatus,
  UserDocument,
  UserRole,
} from '../user/schemas/user.schema';
import { WalletService } from '../wallet/wallet.service';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
  type WalletApplyResult,
} from '../wallet/types/wallet.type';

type Env = Record<string, string | undefined>;

/**
 * BF9 "grant all" runs only on a machine that says it is a development,
 * staging or test box (NODE_ENV) and is not a soft-launch / production
 * server. NODE_ENV unset → refused (fail closed). The test-account flag and
 * the gifts have no environment check: they run on production too (Maulik
 * §87.1; the GDD's test accounts live beside real players).
 */
export function qaGrantAllowed(env: Env): boolean {
  return (
    (env.NODE_ENV === 'development' ||
      env.NODE_ENV === 'staging' ||
      env.NODE_ENV === 'test') &&
    env.SOFT_LAUNCH !== 'true'
  );
}

/** Rename Card item ids (Categories #20): a stack, so a gift always adds one. */
const RENAME_CARD_PREFIX = 'RNC-';

/** Catalog types that are currency or XP, never an item (M08 guard). */
const NOT_AN_ITEM: ReadonlySet<AssetType> = new Set([
  AssetType.CURRENCY,
  AssetType.XP,
  AssetType.COMBO,
]);

export interface TestGiftInput {
  rc?: number;
  rg?: number;
  /** Level XP: level-ups and level rewards follow as normal (Currency #8). */
  lxp?: number;
  itemId?: string;
  reason: string;
  /** Makes a retried call a replay (one ledger row / grant per key). */
  idempotencyKey: string;
}

export interface TestGiftItem {
  id: string;
  name: string;
  type: string;
  rarity: string | null;
}

/** Kit item ids: car id + '-K#' (Store Catalog › Cars, e.g. CAR-004-K2, CAR-M01-K1). */
const KIT_PART_CODE = /^CAR-[A-Z0-9]+-K\d+$/;

/**
 * BF61 item 6: a car kit part. Kit items ship only with their car and are
 * never sold standalone (Store Catalog #2, #9; Car Instance & Kit Model #6),
 * so a gift never gives one on its own: give the car.
 */
export function isKitPart(item: CatalogItem | undefined): boolean {
  return !!item && (item.source === 'kit' || KIT_PART_CODE.test(item.code));
}

/**
 * An item a gift can give: in the catalog, an item (not currency / XP), not
 * draft or archived, not a car kit part (BF61 item 6).
 */
export function giftableItem(item: CatalogItem | undefined): boolean {
  if (!item) return false;
  if (isKitPart(item)) return false;
  if (item.lifecycle === 'draft' || item.lifecycle === 'archived') {
    return false;
  }
  if (item.code.startsWith(RENAME_CARD_PREFIX)) return true;
  return (
    item.type !== null &&
    item.assetId !== null &&
    item.assetId !== undefined &&
    !NOT_AN_ITEM.has(item.type)
  );
}

/**
 * Test accounts (Server & Backend #12, Customer Support #21, Currency #8;
 * M26d, ADM-17b / ADM-47):
 * - The flag is set by an Admin only (route ADMIN-only), with an audit row,
 *   and is refused on any account with a real purchase.
 * - Admin or QA may give RC, RG, LXP and catalog items to flagged accounts
 *   only; every gift needs a reason and is logged (ADM-39). Currency and LXP
 *   move only through the ledger (source `admin`, reference `test_gift`; LXP
 *   level-ups and level rewards as normal); items through the reward-grant
 *   path. Never to a real account.
 * - Flag and gifts work on every environment, production included (§87.1).
 * - "Grant all" (BF9 §39): the live-ops default set, test accounts only;
 *   dev / staging only (environment checked on every call, fail closed).
 */
@Injectable()
export class QaTestAccountService {
  private readonly logger = new Logger(QaTestAccountService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly inventory: PlayerInventoryService,
    private readonly audit: AdminAuditService,
    private readonly lookup: TestAccountLookup,
    private readonly wallet: WalletService,
    private readonly grants: RewardGrantService,
    @Optional() private readonly leaderboards?: LeaderboardService,
    @Optional() private readonly analytics?: AnalyticsIdentityService,
    @Optional() private readonly crewMembers?: CrewMemberService,
    @Optional() private readonly crewScores?: CrewSeasonScoreService,
  ) {}

  private assertAllowed(): void {
    if (!qaGrantAllowed(process.env)) {
      throw new ForbiddenException({
        code: 'QA_NOT_ALLOWED',
        message:
          'QA "grant all" works only with NODE_ENV=development, staging or test (never production / soft launch)',
      });
    }
  }

  private async findUser(userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException({
        code: 'INVALID_USER_ID',
        message: `${userId} is not a user id`,
      });
    }
    const user = await this.users
      .findById(userId, { isTestAccount: 1, role: 1, accStatus: 1 })
      .lean<{
        isTestAccount?: boolean;
        role?: UserRole | null;
        accStatus?: UserAccStatus;
      }>();
    if (!user) throw new NotFoundException('User not found!');
    return user;
  }

  /** ADM-17b card: the flag, and whether a real purchase blocks it. */
  async status(userId: string) {
    const user = await this.findUser(userId);
    return {
      userId,
      isTestAccount: user.isTestAccount === true,
      realPurchase: await this.lookup.hasRealPurchase(userId),
    };
  }

  /** Admin only: marks or clears a test account (audit row: before → after). */
  async setTestAccount(userId: string, on: boolean, reason: string | null) {
    const user = await this.findUser(userId);
    const before = user.isTestAccount === true;
    if (on && !before && (await this.lookup.hasRealPurchase(userId))) {
      throw new ConflictException({
        code: 'REAL_PURCHASE',
        message:
          'This account has a real purchase; it cannot be a test account (Server & Backend #12)',
      });
    }
    await this.users.updateOne(
      { _id: new Types.ObjectId(userId) },
      { $set: { isTestAccount: on } },
    );
    await this.audit.record({
      target: `user:${userId}:isTestAccount`,
      before: { isTestAccount: before },
      after: { isTestAccount: on },
      reason,
    });
    if (before !== on) await this.applyFlagChange(userId, on, user);
    return { userId, isTestAccount: on, changed: before !== on };
  }

  /**
   * The flag applies at once: the legacy mode board (`leaderboards.eligible`),
   * the analytics identity cache (`is_test_account`) and the crew score
   * (a test account's RXP leaves its crew's total). Never throws: the flag
   * itself is already saved, and every reader also checks it.
   */
  private async applyFlagChange(
    userId: string,
    on: boolean,
    user: { role?: UserRole | null; accStatus?: UserAccStatus },
  ): Promise<void> {
    const steps: [string, () => Promise<void> | void][] = [
      [
        'leaderboard',
        () =>
          this.leaderboards?.setEligibleForUser(
            userId,
            !on &&
              !isStaffRole(user.role) &&
              user.accStatus === UserAccStatus.ACTIVE,
          ),
      ],
      ['analytics', () => this.analytics?.forget(userId)],
      [
        'crew',
        async () => {
          const crewId = await this.crewMembers?.findCrewIdByUserId(userId);
          if (crewId) await this.crewScores?.refreshQuietly(crewId);
        },
      ],
    ];
    for (const [name, run] of steps) {
      try {
        await run();
      } catch (error) {
        this.logger.warn(
          `TEST_ACCOUNT_FLAG_FOLLOWUP_FAILED step=${name}: ${String(error)}`,
        );
      }
    }
  }

  /** ADM-17b item picker: catalog items a gift can give. */
  giftItems(): TestGiftItem[] {
    return CATALOG.items
      .filter((item) => giftableItem(item))
      .map((item) => ({
        id: item.code,
        name: item.name,
        type: item.type ?? 'rename_card',
        rarity: item.rarity ?? null,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Admin or QA: gives RC, RG, LXP and/or one catalog item to a flagged test
   * account (Currency #8, Server & Backend #12). Refused for any other account. One audit row with
   * the reason; the key makes a retry a replay.
   */
  async gift(userId: string, input: TestGiftInput, actorId: string | null) {
    return (await this.give(userId, input, actorId)).result;
  }

  /**
   * Deprecated `POST /wallet/admin/credit` (Maulik §87.3): a thin alias of
   * {@link gift}, so there is one gift path: same test-account check, same
   * reason on the audit row. Keeps the old answer (the ledger result). Every
   * use is logged; the route goes once Nischay confirms nothing calls it.
   */
  async legacyCredit(
    body: AdminCreditBody,
    actorId: string | null,
  ): Promise<WalletApplyResult> {
    this.logger.warn(
      `WALLET_ADMIN_CREDIT_DEPRECATED actor=${actorId ?? 'unknown'} user=${body.user_id} currency=${body.currency}`,
    );
    const isRc = body.currency === WalletCurrency.RC;
    const { rcResult, rgResult } = await this.give(
      body.user_id,
      {
        rc: isRc ? body.amount : undefined,
        rg: isRc ? undefined : body.amount,
        reason: body.reason,
        idempotencyKey: body.idempotency_key,
      },
      actorId,
    );
    return (isRc ? rcResult : rgResult) as WalletApplyResult;
  }

  private async give(
    userId: string,
    input: TestGiftInput,
    actorId: string | null,
  ) {
    await this.findUser(userId);
    const rc = input.rc ?? 0;
    const rg = input.rg ?? 0;
    const lxp = input.lxp ?? 0;
    const itemId = input.itemId?.trim() || null;
    if (rc <= 0 && rg <= 0 && lxp <= 0 && !itemId) {
      throw new BadRequestException({
        code: 'EMPTY_GIFT',
        message: 'Give RC, RG, LXP or an item',
      });
    }
    const item = itemId ? catalogItem(itemId) : undefined;
    if (itemId && isKitPart(item)) {
      throw new BadRequestException({
        code: 'KIT_PART_NOT_GIFTABLE',
        message: `${itemId} is a car kit part: kit parts ship only with their car; give the car`,
      });
    }
    if (itemId && !giftableItem(item)) {
      throw new BadRequestException({
        code: 'ITEM_NOT_GIFTABLE',
        message: `${itemId} is not a catalog item a gift can give`,
      });
    }
    await this.lookup.assertGiftable(userId);

    const key = `test_gift:${userId}:${input.idempotencyKey}`;
    const meta = { reason: input.reason, actorId };
    const credit = async (
      currency: WalletCurrency,
      amount: number,
    ): Promise<WalletApplyResult | null> =>
      amount > 0
        ? this.wallet.applyCredit({
            userId,
            currency,
            amount,
            source: WalletSource.ADMIN,
            referenceType: 'test_gift',
            idempotencyKey: `${key}:${currency}`,
            meta,
          })
        : null;

    const rcResult = await credit(WalletCurrency.RC, rc);
    const rgResult = await credit(WalletCurrency.RG, rg);
    // LXP through the ledger grant: Level 50 cap, then level-ups with their
    // RC and level items, exactly as after a match (wallet.afterGrantCommit).
    const lxpResult =
      lxp > 0
        ? await this.wallet.grant({
            userId,
            asset: LedgerAsset.LXP,
            amount: lxp,
            source: WalletSource.ADMIN,
            referenceType: 'test_gift',
            idempotencyKey: `${key}:LXP`,
            meta,
          })
        : null;
    const itemResult =
      itemId && item
        ? await this.grants.grant({
            userId,
            kind: RewardGrantKind.TEST_GIFT,
            grantKey: `${key}:item`,
            item: {
              itemCode: itemId,
              consumable:
                item.consumable === true ||
                itemId.startsWith(RENAME_CARD_PREFIX),
            },
            meta,
          })
        : null;

    const result = {
      userId,
      rc: rcResult && {
        amount: rcResult.amount,
        balanceAfter: rcResult.balanceAfter,
        replay: rcResult.idempotentReplay,
      },
      rg: rgResult && {
        amount: rgResult.amount,
        balanceAfter: rgResult.balanceAfter,
        replay: rgResult.idempotentReplay,
      },
      lxp: lxpResult && {
        amount: lxpResult.granted,
        replay: lxpResult.idempotentReplay,
      },
      item: itemResult?.item
        ? {
            id: itemResult.item.itemCode,
            status: itemResult.item.status,
            replay: !itemResult.created,
          }
        : null,
    };
    const replay =
      (!rcResult || rcResult.idempotentReplay) &&
      (!rgResult || rgResult.idempotentReplay) &&
      (!lxpResult || lxpResult.idempotentReplay) &&
      (!itemResult || !itemResult.created);
    if (!replay) {
      await this.audit.record({
        target: `user:${userId}:test-gift`,
        before: null,
        after: { rc, rg, lxp, item: itemId, result },
        reason: input.reason,
      });
    }
    return { result, rcResult, rgResult };
  }

  /**
   * Admin only: gives a test account every item of the live-ops default set
   * it does not own yet (source `qa`). Refused for normal accounts.
   */
  async grantAll(userId: string, reason: string | null) {
    this.assertAllowed();
    await this.findUser(userId);
    await this.lookup.assertGiftable(userId);
    const result = await this.inventory.grantLiveOpsDefaultSet(userId);
    await this.audit.record({
      target: `inventory:${userId}:qa-grant-all`,
      before: null,
      after: result,
      reason,
    });
    return { userId, ...result };
  }
}
