import { Connection, Types } from 'mongoose';
import type { RedisService } from '@/modules/redis/redis.service';

/** Collections with a top-level userId field (ObjectId). */
const USER_ID_COLLECTIONS = [
  'userAuthProviders',
  'gameOpenLog',
  'gameSetting',
  'feedback-user',
  'friend-req',
  'match-player-data',
  'recent-players',
  'player-inventory',
  'car-configs',
  'daily-reward-progress',
  'rank-progress',
  'player-rank-state',
  'level-progress',
  'achievement-progress',
  'game-data-transactions',
  'leaderboard',
  'account-deletion-requests',
  'inbox_messages',
  'notif_device_tokens',
  'notif_profiles',
  'notif_send_log',
  'notif_delivery_events',
  'daily_reward_claims',
  'lxp_boosts',
  'reward_grants',
  'play_sessions',
  'daily_counters',
  'battle_pass_states',
  // M17 store (orders, wishlist / views, Re-Drop votes, rentals).
  'store_orders',
  'store_players',
  'store_votes',
  'store_rentals',
  // G07 Test Drives.
  'store_test_drives',
  'live_event_states',
  // M18 in-app purchases; M18b review flags.
  'iap_purchases',
  'iap_review_flags',
  // M19 subscriptions (terms, claims, member rewards) and the LOB-06 card state.
  'subscriptions',
  'subscription_cards',
  // M21 Rename Card ledger (every new guest gets the starter card) and saved names.
  'rename_card_credits',
  'user_name_history',
] as const;

/** Friend requests may store either party as sender/receiver. */
const FRIEND_PARTY_FIELDS = ['senderId', 'receiverId'] as const;

export type TrackedDoc = { collection: string; id: string };

/**
 * Removes only documents created by the e2e suite:
 * - test users by id
 * - all known user-scoped rows for those users
 * - optional catalog rows tracked by id
 * - match-history whose roomId matches the test prefix
 * - redis session/user cache keys for those users
 */
export class E2eMongoCleanup {
  readonly runId: string;
  readonly authIdPrefix: string;
  readonly roomIdPrefix: string;

  private userIds = new Set<string>();
  private trackedDocs: TrackedDoc[] = [];
  private matchIds = new Set<string>();

  constructor(runId?: string) {
    this.runId =
      runId ?? `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.authIdPrefix = `e2e-dg-${this.runId}`;
    this.roomIdPrefix = `e2e-room-${this.runId}`;
  }

  trackUser(userId: string): void {
    if (userId && Types.ObjectId.isValid(userId)) {
      this.userIds.add(String(userId));
    }
  }

  trackDoc(collection: string, id: string | undefined | null): void {
    if (!id || !Types.ObjectId.isValid(id)) return;
    this.trackedDocs.push({ collection, id: String(id) });
  }

  trackMatch(id: string | undefined | null): void {
    if (!id || !Types.ObjectId.isValid(id)) return;
    this.matchIds.add(String(id));
  }

  getUserIds(): string[] {
    return [...this.userIds];
  }

  makeGuestAuthId(suffix = ''): string {
    return `${this.authIdPrefix}-${suffix || Math.random().toString(36).slice(2)}`;
  }

  makeRoomId(suffix = ''): string {
    return `${this.roomIdPrefix}-${suffix || Math.random().toString(36).slice(2)}`;
  }

  async run(
    connection: Connection,
    redis?: Pick<RedisService, 'del' | 'delPattern'>,
  ): Promise<{ users: number; docs: number }> {
    const userObjectIds = [...this.userIds]
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));

    let docs = 0;

    // Catalog / free-form docs created during tests (store, gameData, rank-progress by id, …)
    for (const t of this.trackedDocs) {
      try {
        const res = await connection
          .collection(t.collection)
          .deleteOne({ _id: new Types.ObjectId(t.id) });
        docs += res.deletedCount ?? 0;
      } catch {
        // ignore missing collections / already-deleted
      }
    }

    // Explicit match ids + redis match caches
    for (const matchId of this.matchIds) {
      try {
        const res = await connection
          .collection('match-history')
          .deleteOne({ _id: new Types.ObjectId(matchId) });
        docs += res.deletedCount ?? 0;
        if (redis) {
          await redis.del(`matchHistoryData:${matchId}`).catch(() => undefined);
        }
      } catch {
        // ignore
      }
    }

    // Safety net: matches whose roomId was created by this run
    try {
      const res = await connection.collection('match-history').deleteMany({
        roomId: { $regex: `^${escapeRegex(this.roomIdPrefix)}` },
      });
      docs += res.deletedCount ?? 0;
    } catch {
      // ignore
    }

    if (userObjectIds.length > 0) {
      for (const name of USER_ID_COLLECTIONS) {
        try {
          const res = await connection
            .collection(name)
            .deleteMany({ userId: { $in: userObjectIds } });
          docs += res.deletedCount ?? 0;
        } catch {
          // ignore unknown collection
        }
      }

      // friend-req uses senderId / receiverId
      try {
        const or = FRIEND_PARTY_FIELDS.flatMap((field) => [
          { [field]: { $in: userObjectIds } },
        ]);
        const res = await connection.collection('friend-req').deleteMany({
          $or: or,
        });
        docs += res.deletedCount ?? 0;
      } catch {
        // ignore
      }

      // Some schemas store string user ids
      try {
        const userIdStrings = [...this.userIds];
        for (const name of USER_ID_COLLECTIONS) {
          const res = await connection
            .collection(name)
            .deleteMany({ userId: { $in: userIdStrings } });
          docs += res.deletedCount ?? 0;
        }
      } catch {
        // ignore
      }

      try {
        const res = await connection.collection('users').deleteMany({
          _id: { $in: userObjectIds },
        });
        docs += res.deletedCount ?? 0;
      } catch {
        // ignore
      }

      // Orphan guest providers by authId prefix (if user already gone)
      try {
        const res = await connection
          .collection('userAuthProviders')
          .deleteMany({
            authId: { $regex: `^${escapeRegex(this.authIdPrefix)}` },
          });
        docs += res.deletedCount ?? 0;
      } catch {
        // ignore
      }
    }

    if (redis) {
      for (const userId of this.userIds) {
        await Promise.all([
          redis.del(`sessions:${userId}`).catch(() => undefined),
          redis.del(`userData:${userId}:canonical`).catch(() => undefined),
          redis.delPattern(`userData:${userId}:*`).catch(() => undefined),
          redis
            .delPattern(`playerRankState:${userId}:*`)
            .catch(() => undefined),
          redis.del(`userFeedbackData:user:${userId}`).catch(() => undefined),
        ]);
      }
    }

    return { users: this.userIds.size, docs };
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
