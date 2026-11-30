import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import {
  ENTITLED_STATES,
  SubscriptionState,
} from '@/modules/iap/schemas/subscription.schema';
import {
  ProfileView,
  type ProfileViewDocument,
} from './schemas/profile-view.schema';
import {
  KEEP_MS,
  type ViewDay,
  type ViewKind,
  type VipTerm,
} from './profile-views.rules';

export interface CaptainRow {
  userId: string;
  storeCountry: string | null;
}

const oid = (id: string) => new Types.ObjectId(id);
const DUPLICATE_KEY = 11000;

/**
 * BF24: the `profile_views` collection this module owns, plus read-only views
 * of `users` (Player ID, store country), `gameSetting` (SET-12 opt-out) and
 * `subscriptions` (VIP membership).
 */
@Injectable()
export class ProfileViewsRepository {
  constructor(
    @InjectConnection() private readonly db: Connection,
    @InjectModel(ProfileView.name)
    private readonly views: Model<ProfileViewDocument>,
  ) {}

  private col(name: string) {
    return this.db.collection(name);
  }

  /**
   * Marks today's view of this kind. True when it is new for the day (a
   * repeat the same day only moves `lastAt`).
   */
  async record(
    ownerId: string,
    viewerId: string,
    day: string,
    kind: ViewKind,
    at: Date,
  ): Promise<boolean> {
    const other: ViewKind = kind === 'profile' ? 'garage' : 'profile';
    const run = () =>
      this.views
        .findOneAndUpdate(
          { ownerId: oid(ownerId), viewerId: oid(viewerId), day },
          {
            $set: {
              [kind]: true,
              lastAt: at,
              expireAt: new Date(at.getTime() + KEEP_MS),
            },
            $setOnInsert: { [other]: false },
          },
          { upsert: true, returnDocument: 'before', projection: { [kind]: 1 } },
        )
        .lean<{ profile?: boolean; garage?: boolean }>()
        .exec();
    let prev: { profile?: boolean; garage?: boolean } | null;
    try {
      prev = await run();
    } catch (e) {
      // Two first views at the same instant: the loser updates the winner's row.
      if ((e as { code?: number }).code !== DUPLICATE_KEY) throw e;
      prev = await run();
    }
    return !prev || prev[kind] !== true;
  }

  /** The owner's day rows since `since`, newest first. */
  async listForOwner(ownerId: string, since: Date): Promise<ViewDay[]> {
    const rows = await this.views
      .find({ ownerId: oid(ownerId), lastAt: { $gte: since } })
      .sort({ lastAt: -1 })
      .select({ viewerId: 1, profile: 1, garage: 1, lastAt: 1 })
      .lean<
        {
          viewerId: Types.ObjectId;
          profile?: boolean;
          garage?: boolean;
          lastAt: Date;
        }[]
      >()
      .exec();
    return rows.map((r) => ({
      viewerId: String(r.viewerId),
      profile: r.profile === true,
      garage: r.garage === true,
      lastAt: r.lastAt,
    }));
  }

  /** #18: the list from a membership is not kept (all rows, or rows before it began). */
  async deleteOwnerRows(ownerId: string, before?: Date): Promise<number> {
    const r = await this.views
      .deleteMany({
        ownerId: oid(ownerId),
        ...(before ? { lastAt: { $lt: before } } : {}),
      })
      .exec();
    return r.deletedCount ?? 0;
  }

  /** Account deletion: views of and by this Captain. */
  async deleteByUserId(userId: string): Promise<void> {
    if (!Types.ObjectId.isValid(userId)) return;
    await this.views
      .deleteMany({
        $or: [{ ownerId: oid(userId) }, { viewerId: oid(userId) }],
      })
      .exec();
  }

  async captainByPlayerId(playerId: string): Promise<CaptainRow | null> {
    const u = await this.col('users').findOne<{
      _id: Types.ObjectId;
      storeCountry?: string | null;
    }>({ playerId }, { projection: { _id: 1, storeCountry: 1 } });
    return u
      ? { userId: String(u._id), storeCountry: u.storeCountry ?? null }
      : null;
  }

  async storeCountries(userIds: string[]): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    if (userIds.length === 0) return out;
    const rows = await this.col('users')
      .find<{ _id: Types.ObjectId; storeCountry?: string | null }>(
        { _id: { $in: userIds.map(oid) } },
        { projection: { _id: 1, storeCountry: 1 } },
      )
      .toArray();
    for (const r of rows) out.set(String(r._id), r.storeCountry ?? null);
    return out;
  }

  /** SET-12 picks (`privacy.appearInViewerLists`); missing = never set. */
  async viewerListPicks(
    userIds: string[],
  ): Promise<Map<string, boolean | null>> {
    const out = new Map<string, boolean | null>();
    if (userIds.length === 0) return out;
    const rows = await this.col('gameSetting')
      .find<{
        userId: Types.ObjectId;
        privacy?: { appearInViewerLists?: boolean | null };
      }>(
        { userId: { $in: userIds.map(oid) } },
        { projection: { userId: 1, 'privacy.appearInViewerLists': 1 } },
      )
      .toArray();
    for (const r of rows) {
      out.set(String(r.userId), r.privacy?.appearInViewerLists ?? null);
    }
    return out;
  }

  /** The Captain's VIP rows (any state but never-paid). */
  async vipTerms(userId: string): Promise<VipTerm[]> {
    if (!Types.ObjectId.isValid(userId)) return [];
    const rows = await this.col('subscriptions')
      .find<{
        state: SubscriptionState;
        startedAt: Date;
        expiresAt: Date;
        replacedByToken?: string;
      }>(
        {
          userId: oid(userId),
          kind: 'vip',
          state: { $ne: SubscriptionState.PENDING },
        },
        {
          projection: {
            state: 1,
            startedAt: 1,
            expiresAt: 1,
            replacedByToken: 1,
          },
        },
      )
      .toArray();
    return rows.map((r) => ({
      startedAt: r.startedAt,
      expiresAt: r.expiresAt,
      // A replaced row (plan change) never gives perks itself (`hasEntitled`).
      entitled: !r.replacedByToken && ENTITLED_STATES.includes(r.state),
      void: r.state === SubscriptionState.REVOKED,
    }));
  }
}
