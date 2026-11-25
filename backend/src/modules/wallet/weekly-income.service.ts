import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  WalletTransaction,
  WalletTransactionDocument,
} from './schemas/wallet-transaction.schema';
import {
  WeeklyIncomeSeen,
  WeeklyIncomeSeenDocument,
} from './schemas/weekly-income-seen.schema';
import { LedgerAsset, WalletTrxnDirection } from './types/wallet.type';
import {
  addDaysToKey,
  buildWeeklyIncome,
  daysBetweenKeys,
  INCOME_WALLET_SOURCES,
  WEEKS_SHOWN,
  type IncomeDayRow,
  type WeeklyIncomeView,
} from './weekly-income';
import {
  captainRate,
  OWN_RATE_HISTORY_DAYS,
  type IncomeRate,
} from './income-rate';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * M22 ECO-02 Weekly Income statement (GET /wallet/weekly-income). Read only:
 * one aggregate over the player's RC credits for the last 4 Riyadh weeks.
 */
@Injectable()
export class WeeklyIncomeService {
  constructor(
    @InjectModel(WalletTransaction.name)
    private readonly ledger: Model<WalletTransactionDocument>,
    @InjectModel(WeeklyIncomeSeen.name)
    private readonly seen: Model<WeeklyIncomeSeenDocument>,
    @InjectConnection() private readonly db: Connection,
    private readonly clock: ClockService,
    private readonly config: RemoteConfigService,
  ) {}

  async statement(userId: string): Promise<{ data: WeeklyIncomeView }> {
    const now = this.clock.now();
    const weekStart = this.clock.startOfWeek(now);
    const from = new Date(weekStart.getTime() - (WEEKS_SHOWN - 1) * 7 * DAY_MS);
    const [rows, user, seen] = await Promise.all([
      this.dayRows(userId, from),
      this.db
        .collection('users')
        .findOne<{ createdAt?: Date }>(
          { _id: new Types.ObjectId(userId) },
          { projection: { createdAt: 1 } },
        ),
      this.seen
        .findOne({ userId: new Types.ObjectId(userId) }, { weekKey: 1 })
        .lean(),
    ]);
    const today = this.clock.dayKey(now);
    // No createdAt (very old rows): treat the account as older than the window.
    const joinedDay = user?.createdAt
      ? this.clock.dayKey(user.createdAt)
      : addDaysToKey(this.clock.weekKey(from), -7);
    const nextPayday = new Date(weekStart.getTime() + 7 * DAY_MS);
    return {
      data: buildWeeklyIncome(
        rows,
        today,
        joinedDay,
        nextPayday,
        seen?.weekKey ?? null,
      ),
    };
  }

  /** ECO-02a opened: this week's statement is read, the payday dot goes off. */
  async markSeen(userId: string): Promise<{ data: { week_key: string } }> {
    const now = this.clock.now();
    const weekKey = this.clock.weekKey(now);
    await this.seen.updateOne(
      { userId: new Types.ObjectId(userId) },
      { $set: { weekKey, openedAt: now } },
      { upsert: true },
    );
    return { data: { week_key: weekKey } };
  }

  /**
   * ECO-04 days-away rate (Tycoon #9): the Captain's own average over the
   * last 7 full Riyadh days once the account is 7 days old, else the Regular
   * Captain rate (live-ops `economy.regular_rc_per_day`). Read only.
   */
  async rate(userId: string): Promise<IncomeRate> {
    const now = this.clock.now();
    const today = this.clock.dayKey(now);
    const from = new Date(
      this.clock.startOfDay(now).getTime() - OWN_RATE_HISTORY_DAYS * DAY_MS,
    );
    const [economy, user, rows] = await Promise.all([
      this.config.get('economy'),
      this.db
        .collection('users')
        .findOne<{ createdAt?: Date }>(
          { _id: new Types.ObjectId(userId) },
          { projection: { createdAt: 1 } },
        ),
      this.dayRows(userId, from),
    ]);
    // No createdAt (very old rows): the account has more than a week of history.
    const historyDays = user?.createdAt
      ? daysBetweenKeys(this.clock.dayKey(user.createdAt), today)
      : OWN_RATE_HISTORY_DAYS;
    const lastWeekRc = rows
      .filter((r) => r.day < today)
      .reduce((s, r) => s + r.rc, 0);
    return captainRate(economy.regular_rc_per_day, historyDays, lastWeekRc);
  }

  /** RC credited per Riyadh day and ledger source since `from` (income sources only). */
  async dayRows(userId: string, from: Date): Promise<IncomeDayRow[]> {
    const rows = await this.ledger.aggregate<{
      _id: { day: string; source: string };
      rc: number;
    }>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          currency: LedgerAsset.RC,
          direction: WalletTrxnDirection.CREDIT,
          source: { $in: [...INCOME_WALLET_SOURCES] },
          createdAt: { $gte: from },
        },
      },
      {
        $group: {
          _id: {
            day: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$createdAt',
                timezone: 'Asia/Riyadh',
              },
            },
            source: '$source',
          },
          rc: { $sum: '$amount' },
        },
      },
    ]);
    return rows.map((r) => ({
      day: r._id.day,
      source: r._id.source,
      rc: r.rc,
    }));
  }
}
