import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import {
  isMongoTransactionsEnabled,
  runInMongoTransaction,
} from '../../common/mongo/transaction.util';
import {
  PlayerInventory,
  PlayerInventoryDocument,
} from '../player-inventory/schema/player-inventory.schema';
import {
  RenameCardCredit,
  RenameCardCreditDocument,
  RenameCardSource,
} from './schemas/rename-card-credit.schema';

export interface RenameCardChange {
  userId: string;
  /** Cards added (> 0). */
  qty: number;
  source: RenameCardSource;
  /** Unique per change: a retry with the same ref writes nothing. */
  ref: string;
  staffId?: string | null;
  /** BF34a #10: the staff reason (support grant by player). */
  reason?: string | null;
}

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number } | null)?.code === 11000;
}

const oid = (id: string) => new Types.ObjectId(id);

/**
 * M21 · the RNC-001 Rename Card stack (Maulik §38/§40): `renameCards` on the
 * player inventory is the only count; profile, INV-07 and STO-27 all read it.
 * Every change writes its audit row (`rename_card_credits`) in the same
 * transaction, so Σ rows = stack. The row's unique `ref` makes a retry write
 * nothing.
 *
 * With a caller session (the M17 purchase `apply(session)`) the change joins
 * that transaction. Without one it runs in its own transaction; with
 * transactions off (`MONGO_TRANSACTIONS`, single-node Mongo) the two writes
 * run in order and the first is taken back when the second fails.
 */
@Injectable()
export class RenameCardStack {
  private readonly logger = new Logger(RenameCardStack.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(RenameCardCredit.name)
    private readonly rows: Model<RenameCardCreditDocument>,
    @InjectModel(PlayerInventory.name)
    private readonly inventories: Model<PlayerInventoryDocument>,
  ) {}

  /** Rename Cards held (a missing stack is 0). */
  async count(userId: string): Promise<number> {
    if (!Types.ObjectId.isValid(userId)) return 0;
    const doc = await this.inventories
      .findOne({ userId: oid(userId) }, { renameCards: 1 })
      .lean()
      .exec();
    return Math.max(0, Number(doc?.renameCards ?? 0));
  }

  /**
   * Adds cards with their audit row. False when `ref` was already written
   * (a retry): nothing changes. Throws when the player has no inventory.
   */
  async add(
    change: RenameCardChange,
    session: ClientSession | null = null,
  ): Promise<boolean> {
    if (!Number.isInteger(change.qty) || change.qty < 1) {
      throw new Error(`RenameCardStack.add: qty ${change.qty}`);
    }
    if (session) return this.addIn(change, session);
    if (!isMongoTransactionsEnabled()) return this.addInOrder(change);
    try {
      return await runInMongoTransaction(this.connection, (s) =>
        this.addIn(change, s),
      );
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
  }

  /**
   * Uses one card for a new Username, with its audit row (−1). False when
   * the player holds none (nothing written).
   */
  async spend(userId: string, ref: string): Promise<boolean> {
    if (!isMongoTransactionsEnabled()) return this.spendInOrder(userId, ref);
    return runInMongoTransaction(this.connection, (s) =>
      this.spendIn(userId, ref, s),
    );
  }

  /**
   * Takes back the change written under `ref` when the step after it failed
   * (the rename's name write, Remove Username's name change): the row goes
   * and the stack moves back. A row already gone is a no-op.
   */
  async undo(ref: string): Promise<void> {
    const run = async (s: ClientSession | null) => {
      const row = await this.rows
        .findOneAndDelete({ ref }, s ? { session: s } : {})
        .lean()
        .exec();
      if (!row) return;
      const back = -row.qty;
      const res = await this.inventories.updateOne(
        back < 0
          ? { userId: row.userId, renameCards: { $gte: -back } }
          : { userId: row.userId },
        { $inc: { renameCards: back } },
        s ? { session: s } : {},
      );
      if (res.matchedCount === 0) {
        throw new Error(`rename card undo ${ref}: the card is already used`);
      }
    };
    try {
      if (isMongoTransactionsEnabled()) {
        await runInMongoTransaction(this.connection, (s) => run(s));
      } else {
        await run(null);
      }
    } catch (error) {
      this.logger.error(`RENAME_CARD_UNDO_FAILED ref=${ref}: ${String(error)}`);
    }
  }

  // ------------------------------------------------------------- internals

  /** One audit row (`qty` signed: a rename is −1). */
  private row(change: RenameCardChange) {
    return {
      userId: oid(change.userId),
      qty: change.qty,
      source: change.source,
      ref: change.ref,
      staffId:
        change.staffId && Types.ObjectId.isValid(change.staffId)
          ? oid(change.staffId)
          : null,
      ...(change.reason ? { reason: change.reason } : {}),
    };
  }

  private async addIn(
    change: RenameCardChange,
    session: ClientSession,
  ): Promise<boolean> {
    // A duplicate key would abort the caller's transaction: look first.
    const seen = await this.rows
      .exists({ ref: change.ref })
      .session(session)
      .exec();
    if (seen) return false;
    await this.rows.create([this.row(change)], { session });
    const res = await this.inventories.updateOne(
      { userId: oid(change.userId) },
      { $inc: { renameCards: change.qty } },
      { session },
    );
    if (res.matchedCount === 0) {
      throw new NotFoundException('Player inventory not found!');
    }
    return true;
  }

  private async addInOrder(change: RenameCardChange): Promise<boolean> {
    try {
      await this.rows.create([this.row(change)]);
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
    try {
      const res = await this.inventories.updateOne(
        { userId: oid(change.userId) },
        { $inc: { renameCards: change.qty } },
      );
      if (res.matchedCount === 0) {
        throw new NotFoundException('Player inventory not found!');
      }
    } catch (error) {
      await this.rows.deleteOne({ ref: change.ref }).catch(() => undefined);
      throw error;
    }
    return true;
  }

  private async spendIn(
    userId: string,
    ref: string,
    session: ClientSession,
  ): Promise<boolean> {
    const res = await this.inventories.updateOne(
      { userId: oid(userId), renameCards: { $gte: 1 } },
      { $inc: { renameCards: -1 } },
      { session },
    );
    if (res.matchedCount === 0) return false;
    await this.rows.create(
      [this.row({ userId, qty: -1, source: RenameCardSource.RENAME, ref })],
      { session },
    );
    return true;
  }

  private async spendInOrder(userId: string, ref: string): Promise<boolean> {
    const res = await this.inventories.updateOne(
      { userId: oid(userId), renameCards: { $gte: 1 } },
      { $inc: { renameCards: -1 } },
    );
    if (res.matchedCount === 0) return false;
    try {
      await this.rows.create([
        this.row({ userId, qty: -1, source: RenameCardSource.RENAME, ref }),
      ]);
    } catch (error) {
      await this.inventories
        .updateOne({ userId: oid(userId) }, { $inc: { renameCards: 1 } })
        .catch(() => undefined);
      throw error;
    }
    return true;
  }
}
