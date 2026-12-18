import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AdminAuditService,
  type CaptainHistoryRow,
} from '@/modules/admin-audit/admin-audit.service';
import { UserService } from '../user/user.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { WalletService } from '../wallet/wallet.service';
import { RenameCardStack } from '../rename-card/rename-card-stack.service';
import { SettingsService } from '../settings/settings.service';
import { PlayerReportService } from '../player-report/player-report.service';
import { ClockService } from '../clock/clock.service';
import { DevicePlatform, UserAccStatus } from '../user/schemas/user.schema';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { activeSignInMethods } from '../settings/types/settings.types';
import {
  IapPurchase,
  IapPurchaseDocument,
  IapPurchaseStatus,
} from '../iap/schemas/iap-purchase.schema';
import {
  IapReviewFlag,
  IapReviewFlagDocument,
} from '../iap/schemas/iap-review-flag.schema';
import {
  Subscription,
  SubscriptionDocument,
} from '../iap/schemas/subscription.schema';
import {
  PlaySession,
  PlaySessionDocument,
} from '../play-session/schemas/play-session.schema';
import {
  DeviceToken,
  DeviceTokenDocument,
} from '../notif/schemas/device-token.schema';
import { LedgerQueryDto } from '../wallet/dto/wallet.dto';
import {
  PlayerActivity,
  PlayerRecordView,
  PlayerSummaryRow,
} from './types/player-record.types';

export const PLAYER_NOT_FOUND = 'PLAYER_NOT_FOUND';

/**
 * Maulik §112 #3: a Captain's history row as admin screens get it, with the
 * staff member's name (first + last name from ADM-47, else the sign-in
 * username). The audit row itself keeps only the staff id + role. Players
 * never get this: their Inbox shows a notice as from the game.
 */
export type CaptainHistoryView = CaptainHistoryRow & {
  actor_name: string | null;
};
/** M18b review rule (Ashish 2026-11-23): refunds counted over 90 days. */
export const REFUND_WINDOW_DAYS = 90;
/** Subscriptions listed on the record, newest expiry first. */
const MAX_SUBSCRIPTIONS = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const PLAYER_ID = /^\d{10}$/;

function accountStatus(
  s: UserAccStatus | undefined,
): 'active' | 'blocked' | null {
  if (s === UserAccStatus.ACTIVE) return 'active';
  if (s === UserAccStatus.BLOCKED) return 'blocked';
  return null;
}

function platformName(
  p: DevicePlatform | null | undefined,
): 'android' | 'ios' | null {
  if (p === DevicePlatform.ANDROID) return 'android';
  if (p === DevicePlatform.IOS) return 'ios';
  return null;
}

function iso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * BF34a #10 + NEW-9 · ADM-17a/17b Player record for Support. Read only:
 * nothing here changes an account. Never returns auth provider ids or
 * metaData, hashes, tokens or store purchase tokens.
 */
@Injectable()
export class PlayerRecordService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly providers: UserAuthProviderService,
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
    private readonly renameCards: RenameCardStack,
    @Inject(forwardRef(() => SettingsService))
    private readonly settings: SettingsService,
    @Inject(forwardRef(() => PlayerReportService))
    private readonly reports: PlayerReportService,
    private readonly clock: ClockService,
    @InjectModel(IapPurchase.name)
    private readonly purchases: Model<IapPurchaseDocument>,
    @InjectModel(IapReviewFlag.name)
    private readonly reviewFlags: Model<IapReviewFlagDocument>,
    @InjectModel(Subscription.name)
    private readonly subscriptions: Model<SubscriptionDocument>,
    @InjectModel(PlaySession.name)
    private readonly sessions: Model<PlaySessionDocument>,
    @InjectModel(DeviceToken.name)
    private readonly devices: Model<DeviceTokenDocument>,
    // Maulik §106: Captain's history reads the audit log (global module).
    @Optional() private readonly audit?: AdminAuditService,
  ) {}

  /**
   * `GET support/admin/players/:playerId/history` (Maulik §106, Ashish §66):
   * this Captain's moderation rows only, newest first. `before` pages back.
   */
  async history(
    playerId: string,
    page: { limit: number; before?: Date },
  ): Promise<{ data: CaptainHistoryView[]; next_before: string | null }> {
    const user = await this.findPlayer(playerId);
    const [decisions, cases] = await Promise.all([
      this.audit
        ? this.audit.captainHistory(user.playerId, page, String(user._id))
        : [],
      this.reports.historyCases(String(user._id), page),
    ]);
    // SX-73 · Customer Support #22: reports about the Captain are listed too,
    // at the time the case was filed (reason, number of reports, state).
    const reports = cases.map((c): CaptainHistoryRow => ({
      id: `report_case:${c.case_id}`,
      kind: 'report',
      decision: 'reported',
      at: c.filed_at.toISOString(),
      module: 'players',
      actor_id: null,
      role: 'PLAYER',
      route: null,
      method: null,
      outcome: c.status,
      reason: `${c.reports} report${c.reports === 1 ? '' : 's'} · ${c.status}`,
      title: c.reason,
      match_id: null,
      amount_rc: null,
      amount_lxp: null,
      amount_rxp: null,
      amount_exp: null,
      before: null,
      after: { case_id: c.case_id, reports: c.reports, status: c.status },
    }));
    const rows = [...decisions, ...reports]
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, page.limit);
    const names = await this.staffNames(rows.map((r) => r.actor_id));
    return {
      data: rows.map((r) => ({
        ...r,
        actor_name: r.actor_id ? (names.get(r.actor_id) ?? null) : null,
      })),
      next_before: rows.length === page.limit ? rows[rows.length - 1].at : null,
    };
  }

  /**
   * Maulik §112 #3: staff id → "First Last" (ADM-47), falling back to the
   * sign-in username (the email login's id). Unknown ids are left out.
   */
  private async staffNames(
    ids: (string | null)[],
  ): Promise<Map<string, string>> {
    const unique = [
      ...new Set(
        ids.filter((id): id is string => !!id && Types.ObjectId.isValid(id)),
      ),
    ];
    if (!unique.length) return new Map();
    const full = await this.users.findFullNamesByIds(unique);
    const names = new Map<string, string>();
    for (const id of unique) {
      const name = full.get(id)?.trim();
      if (name) {
        names.set(id, name);
        continue;
      }
      const login = await this.providers.findByUserIdAndAuthType(
        id,
        AuthType.EMAIL,
        { authId: 1 },
      );
      if (login?.authId) names.set(id, login.authId);
    }
    return names;
  }

  /** `GET support/admin/players/:playerId/record` (ADM-17b). */
  async record(
    playerId: string,
    ledgerQuery: LedgerQueryDto,
  ): Promise<{ data: PlayerRecordView }> {
    const user = await this.findPlayer(playerId);
    const userId = String(user._id);
    const uid = new Types.ObjectId(userId);
    const since = new Date(
      this.clock.now().getTime() - REFUND_WINDOW_DAYS * DAY_MS,
    );

    const [
      signIn,
      activity,
      balances,
      fortune,
      ledger,
      refunds,
      flag,
      names,
      cards,
      subs,
      reports,
      viewer,
    ] = await Promise.all([
      this.signInMethods(userId),
      this.activity(uid),
      this.wallet.getBalances(userId),
      this.wallet.getFortune(userId),
      this.wallet.getLedger(userId, ledgerQuery),
      this.purchases.countDocuments({
        userId: uid,
        status: IapPurchaseStatus.REFUNDED,
        refundedAt: { $gte: since },
      }),
      this.reviewFlags
        .findOne(
          { userId: uid },
          {
            status: 1,
            reason: 1,
            refunds90d: 1,
            flaggedAt: 1,
            lastRefundAt: 1,
          },
        )
        .lean()
        .exec(),
      this.users.nameHistory(userId),
      this.renameCards.count(userId),
      this.subscriptions
        .find(
          { userId: uid },
          {
            kind: 1,
            productId: 1,
            state: 1,
            startedAt: 1,
            expiresAt: 1,
            autoRenewing: 1,
          },
        )
        .sort({ expiresAt: -1, _id: -1 })
        .limit(MAX_SUBSCRIPTIONS)
        .lean()
        .exec(),
      this.reports.playerSummary(userId),
      this.settings.viewerListStatus(userId),
    ]);

    return {
      data: {
        player: {
          player_id: user.playerId,
          username: user.firstName ?? null,
          account_status: accountStatus(user.accStatus),
          banned_at: iso(user.bannedAt),
          is_test_account: user.isTestAccount === true,
          created_at: iso(user.createdAt),
          platform: platformName(user.primaryPlatform),
        },
        sign_in: signIn,
        activity,
        wallet: {
          balances: {
            rc: balances.data.totalRc ?? 0,
            rg: balances.data.totalRg ?? 0,
          },
          fortune,
          ledger: { data: ledger.data, next_cursor: ledger.nextCursor },
        },
        refunds: {
          window_days: REFUND_WINDOW_DAYS,
          rg_refunds: refunds,
          review: flag
            ? {
                state: flag.status,
                reason: flag.reason,
                refunds_90d: flag.refunds90d,
                flagged_at: iso(flag.flaggedAt),
                last_refund_at: iso(flag.lastRefundAt),
              }
            : null,
        },
        name_history: names.map((n) => ({
          name: n.name,
          changed_at: iso(n.changedAt),
          kind: n.kind ?? null,
        })),
        rename_cards: cards,
        subscriptions: subs.map((s) => ({
          kind: s.kind,
          product_id: s.productId,
          state: s.state,
          started_at: iso(s.startedAt),
          expires_at: iso(s.expiresAt),
          auto_renewing: s.autoRenewing ?? null,
        })),
        reports,
        privacy: viewer,
      },
    };
  }

  /** `GET support/admin/players/summary?ids=` (ADM-17a rows); unknown ids are left out. */
  async summary(ids: string[]): Promise<{ data: PlayerSummaryRow[] }> {
    const unique = [...new Set(ids)].filter((id) => PLAYER_ID.test(id));
    const rows = await Promise.all(
      unique.map(async (playerId): Promise<PlayerSummaryRow | null> => {
        const user = await this.users.findPlayerByPlayerId(playerId, {
          _id: 1,
          playerId: 1,
          firstName: 1,
          accStatus: 1,
          createdAt: 1,
        });
        if (!user?._id) return null;
        const userId = String(user._id);
        const [signIn, activity] = await Promise.all([
          this.signInMethods(userId),
          this.activity(new Types.ObjectId(userId)),
        ]);
        return {
          player_id: user.playerId,
          username: user.firstName ?? null,
          account_status: accountStatus(user.accStatus),
          created_at: iso(user.createdAt),
          sign_in: signIn.methods,
          last_seen_at: activity.last_seen_at,
          app_version: activity.app_version,
        };
      }),
    );
    return { data: rows.filter((r): r is PlayerSummaryRow => r !== null) };
  }

  private async findPlayer(playerId: string) {
    const user = PLAYER_ID.test(playerId)
      ? await this.users.findPlayerByPlayerId(playerId, {
          _id: 1,
          playerId: 1,
          firstName: 1,
          accStatus: 1,
          bannedAt: 1,
          isTestAccount: 1,
          createdAt: 1,
          primaryPlatform: 1,
        })
      : null;
    if (!user?._id) {
      throw new NotFoundException({
        code: PLAYER_NOT_FOUND,
        message: 'Player not found',
      });
    }
    return user;
  }

  /** Sign-in types only (Google / Apple / Guest); never provider ids or metaData. */
  private async signInMethods(userId: string) {
    const rows = await this.providers.findByUserId(userId, {
      authType: 1,
      status: 1,
    });
    return { methods: activeSignInMethods(rows) };
  }

  /**
   * Last seen: the latest play session heartbeat (closed sessions expire
   * after 90 days). App version: the latest push device token (only when
   * the Captain registered for push). `missing` names what is unknown.
   */
  private async activity(uid: Types.ObjectId): Promise<PlayerActivity> {
    const [session, device] = await Promise.all([
      this.sessions
        .findOne({ userId: uid }, { lastSeenAt: 1 })
        .sort({ lastSeenAt: -1 })
        .lean()
        .exec(),
      this.devices
        .findOne(
          { userId: uid, appVersion: { $ne: null } },
          { appVersion: 1, platform: 1, lastSeenAt: 1 },
        )
        .sort({ lastSeenAt: -1 })
        .lean()
        .exec(),
    ]);
    const missing: PlayerActivity['missing'] = [];
    if (!session) missing.push('last_seen');
    if (!device) missing.push('app_version');
    return {
      last_seen_at: iso(session?.lastSeenAt),
      app_version: device?.appVersion ?? null,
      app_platform: device?.platform ?? null,
      app_version_seen_at: iso(device?.lastSeenAt),
      missing,
    };
  }
}
