import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { RemoteConfigService } from '../config/config.service';
import { ClockService } from '../clock/clock.service';
import { WalletService } from '../wallet/wallet.service';
import { insufficientBalanceError } from '../wallet/rg-negative';
import { LedgerAsset, WalletSource } from '../wallet/types/wallet.type';
import { RewardGrantService } from '../reward-grant/reward-grant.service';
import { RewardGrantKind } from '../reward-grant/schemas/reward-grant.schema';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { catalogItem } from '../catalog/catalog.data';
import { AssetType } from '../assetData/schemas/assetData.schema';
import type {
  BattlePassDef,
  BattlePassPlaceholder,
  BattlePassesConfig,
} from '../config/keys/battle-passes.schema';
import { BP_TIERS } from '../config/keys/battle-passes.schema';
import type { SeasonDef } from '../config/keys/season-calendar.schema';
import { riyadhSeasonAt } from '../clock/clock.util';
import type { MissionDef } from '../config/keys/mission-boards.schema';
import {
  bpxpIntoTier,
  catchUpClosed,
  catchUpOptions,
  catchUpSpent,
  chaptersDone,
  claimableTiers,
  isChapterEnd,
  daysLeft,
  isConsumable,
  livePasses,
  passPhase,
  passWindow,
  placeholdersAllowed,
  resolvePasses,
  unmappedPlaceholders,
  tierReached,
  maxTiersBought,
  premiumPlusOffer,
  purchasePayout,
  type CatchUpOption,
  type PassTrack,
  type PassWindow,
} from './battle-pass.rules';
import {
  BattlePassStateRepository,
  type BattlePassStateRow,
} from './repositories/battle-pass-state.repository';
import {
  BATTLE_PASS_PURCHASE,
  devGrantEnabled,
  type BattlePassPurchasePort,
} from './battle-pass-purchase.port';
import type {
  BattlePassItemView,
  BattlePassPassView,
  BattlePassLobbyState,
  BattlePassTierView,
  BattlePassView,
  ClaimResult,
} from './types/battle-pass.types';

/** A legacy `missions` row as the mission claim knows it. */
export type ClaimedMission = {
  seasonId: number;
  missionId: number;
  type: 'DAILY' | 'WEEKLY';
  day: number | null;
  week: number | null;
  taskType: string;
  mode: string;
  target: number;
  difficulty: string;
};

export const bpxpMissionKey = (
  userId: string,
  passId: string,
  m: Pick<ClaimedMission, 'seasonId' | 'missionId'>,
) => `bpxp:mission:${passId}:${userId}:${m.seasonId}:${m.missionId}`;

export const bpClaimKey = (
  userId: string,
  passId: string,
  track: PassTrack,
  tier: number,
) => `battle_pass:${passId}:${track}:${tier}:${userId}`;

/** `meta.rewrite` tag of the BF30 dev grant rewrite (migrations/20261128120100-bf30S1GrantRewrite.js). */
export const BF30_GRANT_REWRITE = 'bf30S1GrantRewrite';

const PACK = {
  '1': 'pack1',
  '5': 'pack5',
  rest: 'rest',
} as const;

/**
 * M23 Battle Pass engine (Battle Pass S1; Module_Plan § M23). Passes are
 * the `battle_passes` config key; the engine reads the pass of the current
 * Riyadh month and the ended pass during its 7-day grace week. BPXP comes
 * only from missions (ledger BPXP rows with `passId`); tier rewards land in
 * the M15 inventory through the shared grant service (source `battle_pass`).
 * Premium, Premium Plus and catch-up are RG spends behind `BATTLE_PASS_PURCHASE` (M17).
 * No RC anywhere in the pass (Rules #7).
 */
@Injectable()
export class BattlePassService {
  private readonly logger = new Logger(BattlePassService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly repo: BattlePassStateRepository,
    private readonly wallet: WalletService,
    private readonly grants: RewardGrantService,
    private readonly analytics: ServerAnalyticsService,
    private readonly providers: UserAuthProviderService,
    @Inject(BATTLE_PASS_PURCHASE)
    private readonly purchase: BattlePassPurchasePort,
  ) {}

  /**
   * Server time for the pass engine. Outside production `BATTLE_PASS_DEV_NOW`
   * (ISO instant) moves only the Battle Pass clock, so the S1 test pass (Dec
   * 2026) can be played on the local server before December.
   */
  now(): Date {
    const dev = process.env.BATTLE_PASS_DEV_NOW;
    if (dev && process.env.NODE_ENV !== 'production') {
      const at = new Date(dev);
      if (!Number.isNaN(at.getTime())) return at;
    }
    return this.clock.now();
  }

  private passes(): Promise<BattlePassesConfig> {
    return this.config.get('battle_passes');
  }

  /** Passes logged once as held by the placeholder guard (per process). */
  private readonly heldLogged = new Set<string>();

  /**
   * The live passes (BF30 guard, Maulik §81.2): a pass whose tiers still hold
   * an unmapped `S1-…` placeholder does not go live; it is logged once.
   */
  private live(cfg: BattlePassesConfig, at: Date) {
    const r = livePasses(cfg, at, placeholdersAllowed());
    for (const w of r.held) {
      if (this.heldLogged.has(w.pass.id)) continue;
      this.heldLogged.add(w.pass.id);
      this.logger.error(
        `BP_PASS_UNMAPPED pass=${w.pass.id}: ${unmappedPlaceholders(w.pass).length} placeholder item(s) not mapped to catalog ids; the pass is not live and not sold`,
      );
    }
    return r;
  }

  // ---------------------------------------------------------------------------
  // View (PRG-07…11, PST-10, FTU-07)
  // ---------------------------------------------------------------------------

  async getView(userId: string): Promise<BattlePassView> {
    const at = this.now();
    const cfg = await this.passes();
    // Reconcile (§31): a purchase payout left owed is finished on the read.
    await this.settlePending(userId, cfg);
    const { active, grace, next } = this.live(cfg, at);
    const seasons = (await this.config.get('season_calendar')).seasons;
    const [activeView, graceView, rg] = await Promise.all([
      active ? this.passView(userId, active, cfg, at, seasons) : null,
      grace ? this.passView(userId, grace, cfg, at, seasons) : null,
      this.rgBalance(userId),
    ]);
    return {
      server_now: at.toISOString(),
      lobby: lobbyState(!!active, !!grace, !!next),
      unclaimed: unclaimedOf(activeView) + unclaimedOf(graceView),
      tier_bpxp: cfg.tier_bpxp,
      tiers: BP_TIERS,
      rg,
      account_linked: await this.accountLinked(userId),
      active: activeView,
      grace: graceView,
      next: next
        ? {
            id: next.pass.id,
            name: next.pass.name.en,
            theme: next.pass.theme,
            month: next.pass.month,
            starts_at: next.start.toISOString(),
            tiers: tierViews(next.pass, cfg.tier_bpxp),
          }
        : null,
    };
  }

  private async passView(
    userId: string,
    w: PassWindow,
    cfg: BattlePassesConfig,
    at: Date,
    seasons: readonly SeasonDef[],
  ): Promise<BattlePassPassView> {
    const state =
      (await this.repo.find(userId, w.pass.id)) ?? this.emptyState(w.pass.id);
    const phase = passPhase(w, at);
    const tier = tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
    const open = phase === 'active' || phase === 'grace';
    const spent = catchUpSpent(state.purchases, w.pass.prices.premium_rg);
    return {
      id: w.pass.id,
      name: w.pass.name.en,
      theme: w.pass.theme,
      month: w.pass.month,
      season: seasonOf(w.start, seasons),
      phase,
      starts_at: w.start.toISOString(),
      ends_at: w.end.toISOString(),
      grace_ends_at: w.graceEnd.toISOString(),
      days_left: daysLeft(phase === 'grace' ? w.graceEnd : w.end, at),
      chapters: w.pass.chapters.map((c) => ({
        name: c.name.en,
        from: c.from,
        to: c.to,
        done: tier >= c.to,
      })),
      tiers: tierViews(w.pass, cfg.tier_bpxp),
      me: {
        bpxp: state.bpxp,
        tier,
        into: bpxpIntoTier(state.bpxp, tier, cfg.tier_bpxp),
        premium: state.premium,
        tiers_bought: state.tiersBought,
        claimed_free: [...state.claimedFree].sort((a, b) => a - b),
        claimed_premium: [...state.claimedPremium].sort((a, b) => a - b),
        claimable_free: open
          ? claimableTiers(
              w.pass,
              'free',
              tier,
              state.premium,
              state.claimedFree,
            )
          : [],
        claimable_premium: open
          ? claimableTiers(
              w.pass,
              'premium',
              tier,
              state.premium,
              state.claimedPremium,
            )
          : [],
        // Premium rewards reached but locked: "Claim n premium rewards now" (PST-10).
        premium_reached_locked: state.premium
          ? 0
          : claimableTiers(w.pass, 'premium', tier, true, []).length,
        chapters_done: chaptersDone(tier),
      },
      prices: {
        premium_rg: w.pass.prices.premium_rg,
        catch_up: open ? catchUpOptions(tier, w.pass.prices, spent) : [],
        // Rules #8 / Ashish §60: at the cap catch-up is not sold (PRG-09 disables it).
        catch_up_closed: open && catchUpClosed(w.pass.prices, spent),
        premium_plus: open
          ? premiumPlusOffer(tier, state.premium, w.pass.prices, spent)
          : null,
      },
      bpxp_frozen: phase !== 'active',
    };
  }

  private emptyState(passId: string): BattlePassStateRow {
    return {
      passId,
      bpxp: 0,
      bpxpKeys: [],
      premium: false,
      premiumAt: null,
      tiersBought: 0,
      claimedFree: [],
      claimedPremium: [],
      purchases: [],
    } as unknown as BattlePassStateRow;
  }

  /** The pass (by id) in a phase that still allows claims and purchases. */
  private async openPass(passId: string): Promise<{
    w: PassWindow;
    cfg: BattlePassesConfig;
    phase: 'active' | 'grace';
  }> {
    const cfg = await this.passes();
    const at = this.now();
    const { active, grace } = resolvePasses(cfg, at);
    const w = [active, grace].find((x) => x?.pass.id === passId) ?? null;
    // BF30 guard (Maulik §81.2): no claim, sale or dev grant on a pass with unmapped placeholders.
    const unmapped = w ? unmappedPlaceholders(w.pass).length : 0;
    if (w && unmapped > 0 && !placeholdersAllowed()) {
      throw new ConflictException({
        code: 'pass_unmapped',
        message: `Battle Pass ${passId} is not live: ${unmapped} placeholder item(s) not mapped yet`,
      });
    }
    if (!w) {
      const known = cfg.passes.some((p) => p.id === passId);
      if (!known)
        throw new NotFoundException({
          code: 'pass_not_found',
          message: `No Battle Pass ${passId}`,
        });
      throw new GoneException({
        code: 'pass_closed',
        message: `Battle Pass ${passId} is not open`,
      });
    }
    return { w, cfg, phase: passPhase(w, at) as 'active' | 'grace' };
  }

  // ---------------------------------------------------------------------------
  // Claims (tier rewards → M15 inventory, source battle_pass)
  // ---------------------------------------------------------------------------

  async claim(
    userId: string,
    passId: string,
    track: PassTrack,
    tier: number,
  ): Promise<ClaimResult> {
    const { w, cfg } = await this.openPass(passId);
    const state = await this.repo.ensure(userId, passId);
    const reached = tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
    const def = w.pass.tiers[tier - 1];
    const code = track === 'premium' ? def?.premium : def?.free;
    if (!def || !code) {
      throw new BadRequestException({
        code: 'no_reward',
        message: `Tier ${tier} has no ${track} reward`,
      });
    }
    if (tier > reached) {
      throw new BadRequestException({
        code: 'tier_not_reached',
        message: `Tier ${tier} is not reached yet`,
      });
    }
    if (track === 'premium' && !state.premium) {
      throw new ForbiddenException({
        code: 'premium_locked',
        message: 'Premium is not unlocked',
      });
    }
    return this.payTier(userId, w.pass, track, tier, code);
  }

  /** Claims every reached, unclaimed reward on both tracks (PST-10 "Claim all"). */
  async claimAll(userId: string, passId: string): Promise<ClaimResult[]> {
    const { w, cfg } = await this.openPass(passId);
    const state = await this.repo.ensure(userId, passId);
    const tier = tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
    const out: ClaimResult[] = [];
    for (const track of ['free', 'premium'] as const) {
      const claimed =
        track === 'free' ? state.claimedFree : state.claimedPremium;
      for (const t of claimableTiers(
        w.pass,
        track,
        tier,
        state.premium,
        claimed,
      )) {
        const def = w.pass.tiers[t - 1];
        out.push(
          await this.payTier(
            userId,
            w.pass,
            track,
            t,
            track === 'free' ? def.free! : def.premium,
          ),
        );
      }
    }
    return out;
  }

  private async payTier(
    userId: string,
    pass: BattlePassDef,
    track: PassTrack,
    tier: number,
    itemCode: string,
  ): Promise<ClaimResult> {
    // Test pass (S1): the tier is marked claimed, no item is granted.
    if (pass.test_rewards) {
      const created = await this.repo.markClaimed(userId, pass.id, track, tier);
      return {
        pass_id: pass.id,
        track,
        tier,
        item: itemView(itemCode, true, pass.placeholders[itemCode]),
        status: 'test_reward',
        created,
      };
    }
    // The grant key makes the payout exactly-once; the claimed list follows it.
    const grant = await this.grants.grant({
      userId,
      kind: RewardGrantKind.BATTLE_PASS,
      grantKey: bpClaimKey(userId, pass.id, track, tier),
      rc: null,
      item: { itemCode, consumable: isConsumable(itemCode) },
      meta: { passId: pass.id, track, tier },
    });
    if (grant.created) this.emitCarAcquired(userId, itemCode);
    await this.repo.markClaimed(userId, pass.id, track, tier);
    return {
      pass_id: pass.id,
      track,
      tier,
      item: itemView(itemCode, false, pass.placeholders[itemCode]),
      status: grant.item?.status ?? 'pending',
      created: grant.created,
    };
  }

  // ---------------------------------------------------------------------------
  // Purchases (RG via M17; dev-only grant for tests)
  // ---------------------------------------------------------------------------

  async buyPremium(userId: string, passId: string, idempotencyKey: string) {
    const { w, cfg, phase } = await this.openPass(passId);
    const state = await this.repo.ensure(userId, passId);
    if (state.premium) {
      const paid = state.purchases.find((p) => p.key === idempotencyKey);
      if (paid) {
        await this.payReached(userId, passId);
        return this.getView(userId);
      }
      throw new BadRequestException({
        code: 'premium_owned',
        message: 'Premium is already unlocked',
      });
    }
    const rg = w.pass.prices.premium_rg;
    const tier = tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
    await this.assertCanSpend(userId, rg);
    await this.purchase.spend(
      {
        userId,
        passId,
        kind: 'premium',
        tiers: 0,
        rg,
        sku: `bp:${passId}:premium`,
        idempotencyKey,
      },
      async (session) => {
        const applied = await this.repo.applyPurchase(
          userId,
          passId,
          {
            kind: 'premium',
            tiers: 0,
            rg,
            via: 'm17',
            key: idempotencyKey,
            orderId: null,
            at: this.now(),
            // every premium reward already reached is paid at once (BP #5; §31)
            payFrom: tier,
            payTo: tier,
          },
          BP_TIERS,
          session,
        );
        await this.assertApplied(applied, userId, passId, idempotencyKey);
      },
    );
    this.emitBuy(userId, passId, phase, 'premium_buy', tier, rg, '');
    await this.payReached(userId, passId);
    return this.getView(userId);
  }

  /**
   * Premium Plus (Rules #5a, #5b; PRG-08d): Premium + 10 tiers for 1,450 RG
   * in one spend, only while Premium is not owned and tier ≤ 40. Prices and
   * the tier count are the pass config's; same in grace week (#12).
   *
   * One purchase (Maulik hand-off §30/§31): the RG debit, the Premium flag and
   * the 10 tiers are one transaction (M17 seam); right after it every premium
   * reward up to the new tier and the free rewards of the 10 added tiers are
   * paid under their exactly-once claim keys. A retry with the same key never
   * charges again; an unfinished payout is finished by the retry, the next
   * state read or the payout sweep.
   */
  async buyPremiumPlus(userId: string, passId: string, idempotencyKey: string) {
    const { w, cfg, phase } = await this.openPass(passId);
    const state = await this.repo.ensure(userId, passId);
    if (state.purchases.some((p) => p.key === idempotencyKey)) {
      await this.payReached(userId, passId);
      return this.getView(userId);
    }
    if (state.premium) {
      throw new BadRequestException({
        code: 'premium_owned',
        message: 'Premium is already unlocked',
      });
    }
    const tier = tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
    // Rules #8 (Ashish BF30 Q5): Plus's tier part counts toward the catch-up cap.
    const offer = premiumPlusOffer(
      tier,
      false,
      w.pass.prices,
      catchUpSpent(state.purchases, w.pass.prices.premium_rg),
    );
    if (!offer) {
      throw new BadRequestException({
        code: 'premium_plus_unavailable',
        message: `No Premium Plus at tier ${tier}`,
      });
    }
    await this.assertCanSpend(userId, offer.rg);
    await this.purchase.spend(
      {
        userId,
        passId,
        kind: 'premium_plus',
        tiers: offer.tiers,
        rg: offer.rg,
        sku: `bp:${passId}:premium_plus`,
        idempotencyKey,
      },
      async (session) => {
        const applied = await this.repo.applyPurchase(
          userId,
          passId,
          {
            kind: 'premium_plus',
            tiers: offer.tiers,
            rg: offer.rg,
            via: 'm17',
            key: idempotencyKey,
            orderId: null,
            at: this.now(),
            payFrom: tier,
            payTo: Math.min(BP_TIERS, tier + offer.tiers),
          },
          maxTiersBought(state.bpxp, cfg.tier_bpxp),
          session,
          state.purchases.length, // priced from this state (Rules #8 cap)
        );
        await this.assertApplied(applied, userId, passId, idempotencyKey);
      },
    );
    // EV-009 premium_buy; pack tells Plus from Premium (take rate, Ashish's soft-launch watch)
    this.emitBuy(
      userId,
      passId,
      phase,
      'premium_buy',
      tier + offer.tiers,
      offer.rg,
      `plus${offer.tiers}_${offer.rg}`,
    );
    if (tier + offer.tiers >= BP_TIERS) {
      this.emitTier(userId, passId, 'complete', BP_TIERS);
    }
    await this.payReached(userId, passId);
    return this.getView(userId);
  }

  // ---------------------------------------------------------------------------
  // Purchase payout (Maulik hand-off §31). Inside the purchase transaction: RG,
  // Premium, tiers and `payoutPending`. After it: the rewards the purchase pays
  // (`purchasePayout`) go through the reward-grant service under the claim
  // keys (exactly once). Reconcile: the retry, every state read and the sweep
  // job finish an owed payout. Never RC. When M17 lands, move the grants into
  // the transaction if the reward-grant service can join it.
  // ---------------------------------------------------------------------------

  /** Right after a purchase: pays what it owes; never fails the purchase. */
  private async payReached(userId: string, passId: string): Promise<void> {
    try {
      const pass = (await this.passes()).passes.find((p) => p.id === passId);
      const state = await this.repo.find(userId, passId);
      if (pass && state) await this.settlePayout(userId, pass, state);
    } catch (e) {
      this.logger.warn(
        `Battle Pass ${passId}: purchase payout for ${userId} failed; owed, the next read or the sweep pays it (${String(e)})`,
      );
    }
  }

  /** Grants every reward the row's purchases still owe, then clears the flag. */
  private async settlePayout(
    userId: string,
    pass: BattlePassDef,
    state: BattlePassStateRow,
  ): Promise<number> {
    const due = purchasePayout(
      pass,
      state.purchases,
      state.claimedFree,
      state.claimedPremium,
    );
    for (const d of due) {
      const def = pass.tiers[d.tier - 1];
      await this.payTier(
        userId,
        pass,
        d.track,
        d.tier,
        d.track === 'free' ? def.free! : def.premium,
      );
    }
    if (state.payoutPending) {
      await this.repo.clearPayoutPending(
        userId,
        pass.id,
        state.purchases.length,
      );
    }
    if (due.length) {
      this.logger.log(
        `Battle Pass ${pass.id}: purchase payout for ${userId}: ${due.length} reward(s) granted`,
      );
    }
    return due.length;
  }

  /** On the state read: this Captain's owed payouts (any pass, open or not). */
  private async settlePending(
    userId: string,
    cfg: BattlePassesConfig,
  ): Promise<void> {
    let rows: BattlePassStateRow[];
    try {
      rows = await this.repo.findPayoutPending(userId, 10);
    } catch (e) {
      this.logger.warn(
        `Battle Pass payout check failed for ${userId} (${String(e)})`,
      );
      return;
    }
    for (const row of rows) {
      const pass = cfg.passes.find((p) => p.id === row.passId);
      if (!pass) continue;
      try {
        await this.settlePayout(userId, pass, row);
      } catch (e) {
        this.logger.warn(
          `Battle Pass ${row.passId}: purchase payout for ${userId} still owed (${String(e)})`,
        );
      }
    }
  }

  /** Payout sweep (`BattlePassPayoutSweepJob`): owed payouts, oldest first. */
  async sweepPayouts(limit = 100): Promise<number> {
    const cfg = await this.passes();
    const rows = await this.repo.findPayoutPending(null, limit);
    let granted = 0;
    for (const row of rows) {
      const pass = cfg.passes.find((p) => p.id === row.passId);
      if (!pass) continue;
      const userId = String(row.userId);
      try {
        granted += await this.settlePayout(userId, pass, row);
      } catch (e) {
        this.logger.warn(
          `Battle Pass ${row.passId}: sweep payout for ${userId} still owed (${String(e)})`,
        );
      }
    }
    return granted;
  }

  /**
   * BF30 dev grant rewrite (Maulik §91.4; migration bf30S1GrantRewrite): an S1
   * reward claimed under a placeholder id was moved to its final id and back
   * to `pending`; this re-runs the normal grant on the row's own key, so the
   * item lands in inventory exactly once and the row is marked complete. No
   * EV-017 for these cars (Maulik §81.3). Called by the payout sweep job.
   */
  async finishRewrittenGrants(limit = 100): Promise<number> {
    const rows = await this.grants.findRewrittenPending(
      RewardGrantKind.BATTLE_PASS,
      BF30_GRANT_REWRITE,
      limit,
    );
    let granted = 0;
    for (const row of rows) {
      const itemCode = row.item?.itemCode;
      if (!itemCode) continue;
      try {
        await this.grants.grant({
          userId: String(row.userId),
          kind: RewardGrantKind.BATTLE_PASS,
          grantKey: row.grantKey,
          rc: null,
          item: { itemCode, consumable: isConsumable(itemCode) },
          meta: row.meta,
        });
        granted += 1;
      } catch (e) {
        this.logger.warn(
          `Battle Pass rewritten grant ${row.grantKey} still owed (${String(e)})`,
        );
      }
    }
    return granted;
  }

  // ---------------------------------------------------------------------------
  // Grace-week end (Battle Pass #26): anything still unclaimed is granted
  // automatically; nothing is lost. Exactly-once claim keys make a repeat or a
  // parallel claim harmless; a row is marked settled only when every grant
  // went through, so a failure is retried on the next tick.
  // ---------------------------------------------------------------------------

  /**
   * Grace-end job (`BattlePassGraceEndJob`): settles up to `limit` rows. Runs
   * on the real server clock, never `BATTLE_PASS_DEV_NOW` (a local playtest
   * must not grant every row of a pass on the shared dev DB); tests pass `at`.
   */
  async autoGrantEnded(
    limit = 200,
    at: Date = this.clock.now(),
  ): Promise<number> {
    const cfg = await this.passes();
    const ended = new Map(
      cfg.passes
        .filter(
          (p) => passPhase(passWindow(p, cfg.grace_days), at) === 'closed',
        )
        .map((p) => [p.id, p] as const),
    );
    const rows = await this.repo.findGraceUnsettled([...ended.keys()], limit);
    let granted = 0;
    for (const row of rows) {
      const pass = ended.get(row.passId);
      if (!pass) continue;
      const userId = String(row.userId);
      try {
        const n = await this.grantUnclaimed(userId, pass, row, cfg.tier_bpxp);
        // EV-009 `auto_claim` (BF29, Analytics › Events): once per Captain and
        // pass, only when something was granted. Sent before the row is
        // marked, so a retry (claims already marked) never sends it again.
        // Still no Inbox note (Maulik §71.4).
        if (n > 0) {
          this.analytics.emit({
            name: 'bp_event',
            userId,
            params: {
              action: 'auto_claim',
              pass_id: pass.id,
              tier: tierReached(row.bpxp, row.tiersBought, cfg.tier_bpxp),
              rg_spent: 0,
              pack: '',
            },
          });
        }
        granted += n;
        await this.repo.markGraceSettled(userId, pass.id, at);
      } catch (e) {
        this.logger.warn(
          `Battle Pass ${row.passId}: grace-end grant for ${userId} failed; retried next tick (${String(e)})`,
        );
      }
    }
    return granted;
  }

  /** Every reward the row reached and has not claimed, both tracks (Premium only when owned). */
  private async grantUnclaimed(
    userId: string,
    pass: BattlePassDef,
    state: BattlePassStateRow,
    tierBpxp: number,
  ): Promise<number> {
    const tier = tierReached(state.bpxp, state.tiersBought, tierBpxp);
    let n = 0;
    for (const track of ['free', 'premium'] as const) {
      const claimed =
        track === 'free' ? state.claimedFree : state.claimedPremium;
      for (const t of claimableTiers(
        pass,
        track,
        tier,
        state.premium,
        claimed,
      )) {
        const def = pass.tiers[t - 1];
        await this.payTier(
          userId,
          pass,
          track,
          t,
          track === 'free' ? def.free! : def.premium,
        );
        n++;
      }
    }
    if (n) {
      this.logger.log(
        `Battle Pass ${pass.id}: grace week ended, ${n} unclaimed reward(s) granted to ${userId}`,
      );
    }
    return n;
  }

  async buyCatchUp(
    userId: string,
    passId: string,
    option: CatchUpOption['id'],
    idempotencyKey: string,
  ) {
    const { w, cfg, phase } = await this.openPass(passId);
    const state = await this.repo.ensure(userId, passId);
    if (state.purchases.some((p) => p.key === idempotencyKey)) {
      return this.getView(userId);
    }
    const tier = tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
    const spent = catchUpSpent(state.purchases, w.pass.prices.premium_rg);
    // Rules #8 / Ashish §60: at the cap catch-up is no longer sold for this pass.
    if (catchUpClosed(w.pass.prices, spent)) {
      throw new ConflictException({
        code: 'catch_up_capped',
        message: `Catch-up is closed for ${passId}: the ${w.pass.prices.catch_up.cap_rg.toLocaleString('en-US')} RG cap is reached`,
      });
    }
    // Rules #8: priced down to what is left of the catch-up cap.
    const offer = catchUpOptions(tier, w.pass.prices, spent).find(
      (o) => o.id === option,
    );
    if (!offer) {
      throw new BadRequestException({
        code: 'catch_up_unavailable',
        message: `No ${option} catch-up at tier ${tier}`,
      });
    }
    await this.assertCanSpend(userId, offer.rg);
    const record = (session: Parameters<typeof this.repo.applyPurchase>[4]) =>
      this.repo.applyPurchase(
        userId,
        passId,
        {
          kind: 'catch_up',
          tiers: offer.tiers,
          rg: offer.rg,
          via: 'm17',
          key: idempotencyKey,
          orderId: null,
          at: this.now(),
        },
        maxTiersBought(state.bpxp, cfg.tier_bpxp),
        session,
        state.purchases.length,
      );
    await this.purchase.spend(
      {
        userId,
        passId,
        kind: 'catch_up',
        tiers: offer.tiers,
        rg: offer.rg,
        sku: `bp:${passId}:catch_up:${offer.id}`,
        idempotencyKey,
      },
      async (session) => {
        await this.assertApplied(
          await record(session),
          userId,
          passId,
          idempotencyKey,
        );
      },
    );
    this.emitBuy(
      userId,
      passId,
      phase,
      'catchup_buy',
      tier + offer.tiers,
      offer.rg,
      `${PACK[offer.id]}_${offer.rg}`,
    );
    if (tier + offer.tiers >= BP_TIERS) {
      this.emitTier(userId, passId, 'complete', BP_TIERS);
    }
    return this.getView(userId);
  }

  /**
   * Inside the purchase transaction: nothing recorded means the RG debit must
   * roll back. A replay of the same key (already recorded) is not an error.
   */
  private async assertApplied(
    applied: boolean,
    userId: string,
    passId: string,
    key: string,
  ): Promise<void> {
    if (applied) return;
    if (await this.repo.findPurchase(userId, passId, key)) return;
    throw new ConflictException({
      code: 'purchase_conflict',
      message: 'The pass changed during the purchase; nothing was charged',
    });
  }

  /** PRG-08c / 09b: guests must link before any purchase; RG short → 08b / 09b. */
  private async assertCanSpend(userId: string, rg: number): Promise<void> {
    if (!(await this.accountLinked(userId))) {
      throw new ForbiddenException({
        code: 'guest_must_link',
        message: 'Link your account to buy',
      });
    }
    const balance = await this.rgBalance(userId);
    if (balance < rg) {
      // M18b: below zero (a refunded pack) → RG_NEGATIVE.
      throw insufficientBalanceError('RG', balance, `Needs ${rg} RG`);
    }
  }

  /**
   * Dev-only grant (tests, Play Mode on the local server; off in production):
   * Premium and / or catch-up tiers without an RG debit, and BPXP on the
   * ledger (source `admin`, this pass) to stand in for missions.
   */
  async devGrant(
    userId: string,
    passId: string,
    body: { premium?: boolean; tiers?: number; bpxp?: number },
  ) {
    if (!devGrantEnabled()) {
      throw new NotFoundException();
    }
    const { cfg } = await this.openPass(passId);
    const at = this.now();
    const tag = `${at.getTime()}:${Math.random().toString(36).slice(2, 8)}`;
    if (body.premium) {
      await this.repo.applyPurchase(
        userId,
        passId,
        {
          kind: 'premium',
          tiers: 0,
          rg: 0,
          via: 'dev_grant',
          key: `dev:${tag}:premium`,
          orderId: null,
          at,
        },
        BP_TIERS,
      );
    }
    if (body.tiers && body.tiers > 0) {
      const state = await this.repo.ensure(userId, passId);
      const left =
        BP_TIERS - tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
      const tiers = Math.min(body.tiers, left);
      if (tiers > 0) {
        await this.repo.applyPurchase(
          userId,
          passId,
          {
            kind: 'catch_up',
            tiers,
            rg: 0,
            via: 'dev_grant',
            key: `dev:${tag}:tiers`,
            orderId: null,
            at,
          },
          maxTiersBought(state.bpxp, cfg.tier_bpxp),
        );
      }
    }
    if (body.bpxp && body.bpxp > 0) {
      await this.creditBpxp(
        userId,
        passId,
        body.bpxp,
        `bpxp:dev:${passId}:${userId}:${tag}`,
        WalletSource.ADMIN,
        {
          referenceType: 'battle_pass_dev',
        },
      );
    }
    return this.getView(userId);
  }

  // ---------------------------------------------------------------------------
  // BPXP (missions only, Rules #4)
  // ---------------------------------------------------------------------------

  /**
   * BPXP for a claimed mission: the `mission_boards` row of the active pass's
   * board that matches the mission (cadence, task type, mode, target,
   * difficulty; the day / week picks between equal rows). Credited once per
   * (pass, player, mission) to the pass of the current month; nothing during
   * a month without a pass, and the ended pass stays frozen (Rules #12).
   */
  async grantForMissionClaim(
    userId: string,
    mission: ClaimedMission,
  ): Promise<{ passId: string; bpxp: number } | null> {
    const at = this.now();
    const cfg = await this.passes();
    const { active } = this.live(cfg, at);
    if (!active) return null;
    const row = await this.boardRow(active.pass, mission);
    if (!row || row.bpxp <= 0) {
      this.logger.warn(
        `BPXP_NO_BOARD_ROW pass=${active.pass.id} season=${mission.seasonId} mission=${mission.missionId}`,
      );
      return { passId: active.pass.id, bpxp: 0 };
    }
    await this.creditBpxp(
      userId,
      active.pass.id,
      row.bpxp,
      bpxpMissionKey(userId, active.pass.id, mission),
      WalletSource.MISSION,
      {
        referenceType: 'mission',
        referenceId: `${mission.seasonId}:${mission.missionId}`,
        boardId: row.id,
      },
    );
    return { passId: active.pass.id, bpxp: row.bpxp };
  }

  /**
   * M24: BPXP for a completed live-event mission. The amount comes from the
   * event config; credited once per (pass, player, event, mission) to the
   * active pass, nothing during a month without a pass.
   */
  async grantForEventMission(
    userId: string,
    eventId: string,
    missionId: string,
    bpxp: number,
  ): Promise<{ passId: string; bpxp: number } | null> {
    const { active } = this.live(await this.passes(), this.now());
    if (!active || bpxp <= 0) return null;
    await this.creditBpxp(
      userId,
      active.pass.id,
      bpxp,
      `bpxp:event:${active.pass.id}:${userId}:${eventId}:${missionId}`,
      WalletSource.MISSION,
      {
        referenceType: 'live_event_mission',
        referenceId: `${eventId}:${missionId}`,
      },
    );
    return { passId: active.pass.id, bpxp };
  }

  /** BPXP a mission pays on the current pass (Missions board chip), or null without a pass / row. */
  async bpxpForMission(mission: ClaimedMission): Promise<number | null> {
    const cfg = await this.passes();
    const { active } = this.live(cfg, this.now());
    if (!active) return null;
    return (await this.boardRow(active.pass, mission))?.bpxp ?? null;
  }

  /** One lookup table for a list of missions (board view). */
  async bpxpLookup(): Promise<((m: ClaimedMission) => number | null) | null> {
    const cfg = await this.passes();
    const { active } = this.live(cfg, this.now());
    if (!active) return null;
    const boards = await this.config.get('mission_boards');
    const board = boards.passes.find(
      (p) => p.pass_id === active.pass.mission_board,
    );
    if (!board) return null;
    return (m) => matchBoardRow(board.missions, m)?.bpxp ?? null;
  }

  private async boardRow(
    pass: BattlePassDef,
    mission: ClaimedMission,
  ): Promise<MissionDef | null> {
    const boards = await this.config.get('mission_boards');
    const board = boards.passes.find((p) => p.pass_id === pass.mission_board);
    return board ? matchBoardRow(board.missions, mission) : null;
  }

  private async creditBpxp(
    userId: string,
    passId: string,
    amount: number,
    key: string,
    source: WalletSource,
    meta: Record<string, unknown> & {
      referenceType: string;
      referenceId?: string;
    },
  ): Promise<void> {
    const cfg = await this.passes();
    const before = await this.repo.ensure(userId, passId);
    const res = await this.wallet.grant({
      userId,
      asset: LedgerAsset.BPXP,
      amount,
      source,
      idempotencyKey: key,
      referenceType: meta.referenceType,
      referenceId: meta.referenceId,
      passId,
      meta,
    });
    if (res.granted <= 0) return;
    const added = await this.repo.addBpxp(userId, passId, key, res.granted);
    if (!added) return;
    const from = tierReached(before.bpxp, before.tiersBought, cfg.tier_bpxp);
    const to = tierReached(
      before.bpxp + res.granted,
      before.tiersBought,
      cfg.tier_bpxp,
    );
    if (to > from) {
      this.emitTier(
        userId,
        passId,
        to >= BP_TIERS ? 'complete' : 'tier_up',
        to,
      );
    }
  }

  private emitTier(
    userId: string,
    passId: string,
    action: 'tier_up' | 'complete',
    tier: number,
  ): void {
    this.analytics.emit({
      name: 'bp_event',
      userId,
      params: { action, pass_id: passId, tier, rg_spent: 0, pack: '' },
    });
  }

  /**
   * EV-017 `car_acquired` (source `bp`) when a pass reward is a car: a tap,
   * Claim all, the Premium payout or the grace-end auto-grant (Maulik §71.4:
   * the events any grant fires; RC / RG send EV-004 from the wallet).
   */
  private emitCarAcquired(userId: string, itemCode: string): void {
    const item = catalogItem(itemCode);
    if (item?.type !== AssetType.CAR_SKIN) return;
    this.analytics.emit({
      name: 'car_acquired',
      userId,
      params: {
        car_model: item.modelCode ?? '',
        car_theme: item.name,
        rarity: item.rarity ?? '',
        source: 'bp',
        kit_items: item.kit?.length ?? 0,
        rc_price: 0,
        rg_price: 0,
      },
    });
  }

  private emitBuy(
    userId: string,
    passId: string,
    phase: 'active' | 'grace',
    action: 'premium_buy' | 'catchup_buy',
    tier: number,
    rg: number,
    pack: string,
  ): void {
    this.analytics.emit({
      name: 'bp_event',
      userId,
      params: {
        action: phase === 'grace' ? 'grace_buy' : action,
        pass_id: passId,
        tier,
        rg_spent: rg,
        pack,
      },
    });
  }

  private async rgBalance(userId: string): Promise<number> {
    try {
      return (await this.wallet.getBalances(userId)).data.totalRg ?? 0;
    } catch {
      return 0;
    }
  }

  private async accountLinked(userId: string): Promise<boolean> {
    const docs = await this.providers.findActiveByUserId(userId, {
      authType: 1,
    });
    return docs.some((p) => p.authType !== AuthType.GUEST);
  }

  /** SET-14 data export hook (Legal Rule 2). */
  exportRows(userId: string): Promise<unknown[]> {
    return this.repo.findForExport(userId);
  }

  deleteByUserId(userId: string) {
    return this.repo.deleteByUserId(userId);
  }
}

const MODE: Record<string, MissionDef['mode']> = {
  DRIFT_DUEL: 'drift_duel',
  ELIMINATION: 'elimination',
  DRIFT_CLUB: 'drift_club',
  TRAINING: 'training',
};

/** Days 29–31 repeat the week-4 board (Rules #17): day 29 → 22. */
function boardDay(day: number): number {
  const d = ((day - 1) % 31) + 1;
  return d > 28 ? d - 7 : d;
}

/** The board row for a legacy mission (see `grantForMissionClaim`). */
export function matchBoardRow(
  rows: readonly MissionDef[],
  m: ClaimedMission,
): MissionDef | null {
  const type = m.type === 'WEEKLY' ? 'weekly' : 'daily';
  const same = rows.filter(
    (r) =>
      r.type === type &&
      String(r.task_type) === m.taskType &&
      r.mode === MODE[m.mode] &&
      r.target === m.target &&
      r.difficulty === String(m.difficulty).toLowerCase(),
  );
  if (same.length <= 1) return same[0] ?? null;
  const ofType = rows.filter((r) => r.type === type);
  const first = Math.min(...ofType.map((r) => r.index));
  const rel =
    type === 'weekly' ? (((m.week ?? 1) - 1) % 4) + 1 : boardDay(m.day ?? 1);
  return same.find((r) => r.index - first + 1 === rel) ?? same[0];
}

/** Test pass names (Pass-07e board): titles keep their "… Title" shape. */
export const TEST_REWARD_NAME = '[TEST REWARD]';
export const TEST_TITLE_NAME = '"[TITLE NAME]" Title';

/** Battle Pass #26 Lobby red dot: a pass view's reached, unclaimed rewards. */
export function unclaimedOf(v: BattlePassPassView | null): number {
  if (!v) return 0;
  return v.me.claimable_free.length + v.me.claimable_premium.length;
}

/** LOB-01 button state (Battle Pass Rule 25): live pass, else grace week, else next pass, else none. */
export function lobbyState(
  active: boolean,
  grace: boolean,
  next: boolean,
): BattlePassLobbyState {
  if (active) return 'active';
  if (grace) return 'grace';
  return next ? 'next' : 'none';
}

/** A pass's tiers with item names / rarity (test pass: placeholders), and the chapter reveals. */
function tierViews(
  pass: BattlePassDef,
  tierBpxp: number,
): BattlePassTierView[] {
  const view = (code: string) =>
    itemView(code, pass.test_rewards, pass.placeholders[code]);
  return pass.tiers.map((t) => ({
    tier: t.tier,
    bpxp: t.tier * tierBpxp,
    free: t.free ? view(t.free) : null,
    premium: view(t.premium),
    chapter_end: isChapterEnd(t.tier),
  }));
}

/**
 * Display fields of a pass item from the M15 item master (EN, Phase 1). A
 * test-pass item keeps its type / rarity / art as the stand-in and shows a
 * placeholder name. A BF30 placeholder item (`S1-03F`, `ph`) shows its own
 * name and rarity on the stand-in's art (`art_pending`). A catalog item on
 * interim art (`artTemp`, e.g. the S1 Sandstorm items, Maulik §91.3) shows
 * its own name / rarity / id and the `artFrom` item's art the same way.
 */
export function itemView(
  code: string,
  placeholder = false,
  ph?: BattlePassPlaceholder,
): BattlePassItemView {
  const it = catalogItem(ph?.stand_in ?? code);
  const temp = !ph && it?.artTemp && it.artFrom ? it.artFrom : null;
  const type = it?.type ?? (code.startsWith('RNC-') ? 'rename_card' : null);
  return {
    code,
    name: placeholder
      ? type === AssetType.PLAYER_TITLE
        ? TEST_TITLE_NAME
        : TEST_REWARD_NAME
      : (ph?.name ?? it?.name ?? code),
    type,
    rarity: ph?.rarity ?? it?.rarity ?? null,
    asset_id: it?.assetId ?? null,
    model_code: it?.modelCode ?? null,
    car_code: it?.carCode ?? null,
    kit_count: it?.kitCount ?? 0,
    placeholder,
    art_pending: !!ph || !!temp,
    stand_in: ph ? (ph.stand_in ?? null) : temp,
  };
}

/** The season containing the pass start (Rules #2); null before season 1. */
function seasonOf(
  passStart: Date,
  seasons: readonly SeasonDef[],
): { id: number; name: string | null } | null {
  const season = riyadhSeasonAt(passStart, seasons);
  return season ? { id: season.id, name: season.name?.en ?? null } : null;
}
