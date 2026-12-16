import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '@/modules/audit/audit.service';
import { AuthService } from '@/modules/auth/auth.service';
import { RedisService } from '@/modules/redis/redis.service';
import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { UserAuthProviderService } from '@/modules/user-auth-provider/user-auth-provider.service';
import { UserAccStatus, UserRole } from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';
import type { CreateStaffDto, UpdateStaffProfileDto } from './dto/staff.dto';

export interface StaffRow {
  id: string;
  name: string;
  /** BF34b fix 25: editable parts of the name. */
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  role: UserRole;
  roleName: string;
  active: boolean;
  /** Start of the current session (null when signed out). */
  lastSignIn: string | null;
  /** Must set a new password at the next sign-in (after a reset). */
  passwordReset: boolean;
}

/**
 * ADM-47 Staff and roles (ADMIN only): list, add, change role, reset
 * password, deactivate. Sign-in is username + password (decision
 * 2026-10-22). There is always at least one active Admin. Roles are the
 * shared enum (M26a); staff are hidden from player lists. Every change is
 * audited.
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly users: UserService,
    private readonly auth: AuthService,
    private readonly providers: UserAuthProviderService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<{ data: StaffRow[] }> {
    const staff = await this.users.findStaff();
    const ids = staff.map((u) => String(u._id));
    const logins = new Map(
      (await this.providers.findEmailRowsByUserIds(ids)).map((p) => [
        String(p.userId),
        p,
      ]),
    );
    const data = await Promise.all(
      staff.map(async (u): Promise<StaffRow> => {
        const id = String(u._id);
        const login = logins.get(id);
        const session = await this.redis.hgetall(`sessions:${id}`);
        const started = session?.createdAt ? new Date(session.createdAt) : null;
        const role = u.role as UserRole;
        return {
          id,
          name:
            [u.firstName, u.lastName].filter(Boolean).join(' ') || u.playerId,
          firstName: u.firstName ?? null,
          lastName: u.lastName ?? null,
          username: login?.authId ?? null,
          role,
          roleName: UserRole[role] ?? String(role),
          active: u.accStatus === UserAccStatus.ACTIVE,
          lastSignIn:
            started && !Number.isNaN(started.getTime())
              ? started.toISOString()
              : null,
          passwordReset: login?.metaData?.mustChangePassword === true,
        };
      }),
    );
    return { data };
  }

  /** New staff sign in with the given password and set their own at once. */
  async invite(dto: CreateStaffDto) {
    const id = await this.auth.createEmailAccount(
      {
        email: dto.username,
        password: dto.password,
        first_name: dto.firstName,
        last_name: dto.lastName,
      },
      dto.role,
      { mustChangePassword: true },
    );
    await this.audit.record({
      target: `staff:${id}`,
      before: null,
      after: { username: dto.username, role: UserRole[dto.role] },
    });
    return { message: 'Staff account created', data: { id } };
  }

  /**
   * BF34b fix 25: edit the name and the sign-in username. The username must
   * be free; the person signs in with the new one from the next sign-in.
   */
  async updateProfile(id: string, dto: UpdateStaffProfileDto) {
    const staff = (await this.users.findStaff()).find(
      (u) => String(u._id) === id,
    );
    if (!staff) throw new NotFoundException('Staff account not found');
    const before: Record<string, string | null> = {};
    const after: Record<string, string | null> = {};

    const firstName = dto.firstName?.trim();
    const lastName = dto.lastName?.trim();
    const nameChange: { firstName?: string; lastName?: string } = {};
    if (firstName && firstName !== staff.firstName) {
      nameChange.firstName = firstName;
      before.firstName = staff.firstName ?? null;
      after.firstName = firstName;
    }
    if (lastName && lastName !== staff.lastName) {
      nameChange.lastName = lastName;
      before.lastName = staff.lastName ?? null;
      after.lastName = lastName;
    }

    const username = dto.username?.trim();
    const login = (await this.providers.findEmailRowsByUserIds([id]))[0];
    let usernameChange = false;
    if (username && username !== login?.authId) {
      if (!login) throw new BadRequestException('No username sign-in to edit');
      const taken = await this.providers.findByAuthTypeAndAuthId(
        AuthType.EMAIL,
        username,
      );
      if (taken && String(taken.userId) !== id) {
        throw new BadRequestException('Username already in use');
      }
      usernameChange = true;
      before.username = login.authId;
      after.username = username;
    }

    if (!usernameChange && !Object.keys(nameChange).length) {
      return { message: 'Nothing to change' };
    }
    // Names first: a taken name fails before the username moves.
    if (Object.keys(nameChange).length) {
      await this.users.updateById(id, nameChange, undefined, UserRole.ADMIN);
    }
    if (usernameChange) {
      try {
        await this.providers.updateById(String(login._id), {
          authId: username,
        });
      } catch (error) {
        // Two saves of the same new username at once: the unique index refuses the
        // second (E11000) after the check above passed. Put the name back so the
        // refused save changes nothing, and answer as the check would.
        if ((error as { code?: number })?.code !== 11000) throw error;
        if (Object.keys(nameChange).length) {
          await this.users.updateById(
            id,
            {
              ...(nameChange.firstName !== undefined && staff.firstName
                ? { firstName: staff.firstName }
                : {}),
              ...(nameChange.lastName !== undefined && staff.lastName
                ? { lastName: staff.lastName }
                : {}),
            },
            undefined,
            UserRole.ADMIN,
          );
        }
        throw new BadRequestException('Username already in use');
      }
    }
    await this.audit.record({ target: `staff:${id}`, before, after });
    return { message: 'Staff details updated' };
  }

  async setRole(id: string, role: UserRole, actorId?: string) {
    if (role !== UserRole.ADMIN) await this.assertNotLastAdmin(id);
    const change = await this.users.setStaffRole(id, role, actorId);
    await this.audit.record({
      target: `staff:${id}:role`,
      before: { role: UserRole[change.before as UserRole] },
      after: { role: UserRole[change.after] },
    });
    return { message: 'Role updated' };
  }

  async setActive(id: string, active: boolean, actorId?: string) {
    if (!active) await this.assertNotLastAdmin(id);
    await this.users.updateById(
      id,
      { accStatus: active ? UserAccStatus.ACTIVE : UserAccStatus.BLOCKED },
      actorId,
      UserRole.ADMIN,
    );
    // BF68 A3: deactivating ends that person's session at once (as a password
    // reset does); the auth middleware also refuses a non-active account.
    if (!active) await this.auth.revokeSession(id);
    await this.audit.record({
      target: `staff:${id}:status`,
      before: { active: !active },
      after: { active },
    });
    return { message: active ? 'Account active' : 'Account deactivated' };
  }

  /** A one-time password, returned once; the person changes it at sign-in. */
  async resetPassword(id: string) {
    const oneTime = await this.auth.resetPassword(id);
    await this.audit.record({
      target: `staff:${id}:password`,
      before: null,
      after: { password: 'reset (one-time)' },
    });
    return {
      message: 'Password reset; share the one-time password privately',
      data: { oneTimePassword: oneTime },
    };
  }

  /** There must always be at least one active Admin (ADM-47). */
  private async assertNotLastAdmin(id: string) {
    const admins = (await this.users.findStaff()).filter(
      (u) => u.role === UserRole.ADMIN && u.accStatus === UserAccStatus.ACTIVE,
    );
    if (admins.length === 1 && String(admins[0]._id) === id) {
      throw new BadRequestException(
        'The last active Admin cannot be deactivated or moved to another role',
      );
    }
  }
}
