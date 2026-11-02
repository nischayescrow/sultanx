import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { User } from '@/modules/user/schemas/user.schema';
import { UserAuthProvider } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { MatchHistory } from '@/modules/match-history/schemas/match-history.schema';
import { OwnedRows } from './account-data.tables';

/** Rows per export section; the file says which sections hit it. */
export const EXPORT_SECTION_LIMIT = 20_000;

/**
 * Reads and deletes one account's rows across modules for M12 export and
 * account purge. Models are registered by `AccountDataModule` with their
 * owners' schemas (see `ACCOUNT_DATA_MODELS`).
 */
@Injectable()
export class AccountDataRepository {
  constructor(@InjectConnection() private readonly conn: Connection) {}

  private oid(userId: string) {
    return new Types.ObjectId(userId);
  }

  async deleteOwned(rows: readonly OwnedRows[], userId: string) {
    const id = this.oid(userId);
    await Promise.all(
      rows.map((r) => this.conn.model(r.model).deleteMany({ [r.field]: id })),
    );
  }

  findUser(userId: string): Promise<Record<string, unknown> | null> {
    return this.conn
      .model(User.name)
      .findById(this.oid(userId))
      .lean<Record<string, unknown>>();
  }

  /** Sign-in method types only; provider subject ids are not exported. */
  async providerTypes(
    userId: string,
  ): Promise<{ authType: number; status: number }[]> {
    return this.conn
      .model(UserAuthProvider.name)
      .find({ userId: this.oid(userId) }, { _id: 0, authType: 1, status: 1 })
      .lean<{ authType: number; status: number }[]>();
  }

  /** Newest first, up to `EXPORT_SECTION_LIMIT` + 1 (to detect truncation). */
  findOwned(row: OwnedRows, userId: string): Promise<unknown[]> {
    return this.conn
      .model(row.model)
      .find({ [row.field]: this.oid(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>();
  }

  /**
   * Legal Rule 3: strips the Captain's name and id from Match History
   * scoreboards (the scoreboard stores either the user id or the public
   * Player ID).
   */
  async anonymiseMatchHistory(ids: string[], name: string): Promise<number> {
    const res = await this.conn.model(MatchHistory.name).updateMany(
      { 'scoreboard.playerId': { $in: ids } },
      {
        $set: {
          'scoreboard.$[p].player_name': name,
          'scoreboard.$[p].playerId': '',
        },
      },
      { arrayFilters: [{ 'p.playerId': { $in: ids } }] },
    );
    return res.modifiedCount;
  }
}
