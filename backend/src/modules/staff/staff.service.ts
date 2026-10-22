import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '@/modules/audit/audit.service';
import { AuthService } from '@/modules/auth/auth.service';
import { RedisService } from '@/modules/redis/redis.service';
import { UserAuthProviderService } from '@/modules/user-auth-provider/user-auth-provider.service';
import { UserAccStatus, UserRole } from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';
import type { CreateStaffDto } from './dto/staff.dto';

export interface StaffRow {
  id: string;
  name: string;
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
