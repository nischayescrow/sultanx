import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { User, UserDocument } from '../user/schemas/user.schema';

type Env = Record<string, string | undefined>;

/**
 * QA "grant all" runs only on a machine that says it is a development,
 * staging or test box (NODE_ENV) and is not a soft-launch / production
 * server. NODE_ENV unset (as on the servers today) → refused. Same rule as
 * M18's fake receipt validator (fail closed).
 */
export function qaGrantAllowed(env: Env): boolean {
  return (
    (env.NODE_ENV === 'development' ||
      env.NODE_ENV === 'staging' ||
      env.NODE_ENV === 'test') &&
    env.SOFT_LAUNCH !== 'true'
  );
}

/**
 * BF9 §39 (Ashish 2026-11-23; Maulik §44 #2): normal accounts get the
 * starter list only; QA test accounts can get the whole live-ops default set
 * ("grant all") on dev / staging.
 * - The test account is a server-side user flag (`isTestAccount`), set only
 *   by staff (ADMIN route) with an audit row; the player can never set it and
 *   it never comes from live-ops config.
 * - Every call checks the environment again (fail closed).
 * - No admin screen (not in the GDD).
 */
@Injectable()
export class QaTestAccountService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly inventory: PlayerInventoryService,
    private readonly audit: AdminAuditService,
  ) {}

  private assertAllowed(): void {
    if (!qaGrantAllowed(process.env)) {
      throw new ForbiddenException({
        code: 'QA_NOT_ALLOWED',
        message:
          'QA test accounts work only with NODE_ENV=development, staging or test (never production / soft launch)',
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
      .findById(userId, { isTestAccount: 1 })
      .lean<{ isTestAccount?: boolean }>();
    if (!user) throw new NotFoundException('User not found!');
    return user;
  }

  /** Staff only: marks or clears a QA test account (audit row: before → after). */
  async setTestAccount(userId: string, on: boolean, reason: string | null) {
    this.assertAllowed();
    const before = Boolean((await this.findUser(userId)).isTestAccount);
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
    return { userId, isTestAccount: on, changed: before !== on };
  }

  /**
   * Staff only: gives a test account every item of the live-ops default set
   * it does not own yet (source `qa`). Refused for normal accounts.
   */
  async grantAll(userId: string, reason: string | null) {
    this.assertAllowed();
    const user = await this.findUser(userId);
    if (!user.isTestAccount) {
      throw new ForbiddenException({
        code: 'NOT_TEST_ACCOUNT',
        message: `${userId} is not a QA test account`,
      });
    }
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
