import { BadRequestException } from '@nestjs/common';
import { UserAccStatus, UserRole } from '@/modules/user/schemas/user.schema';
import { StaffService } from './staff.service';

const ADMIN_ID = '64b000000000000000000001';
const OTHER_ADMIN_ID = '64b000000000000000000009';
const DESIGN_ID = '64b000000000000000000003';
const ACTOR_ID = '64b00000000000000000000a';

const staffRow = (
  id: string,
  role: UserRole,
  accStatus = UserAccStatus.ACTIVE,
) => ({ _id: id, role, accStatus });

function setup(staff: ReturnType<typeof staffRow>[]) {
  const users = {
    findStaff: jest.fn().mockResolvedValue(staff),
    updateById: jest.fn().mockResolvedValue({}),
  };
  const auth = { revokeSession: jest.fn().mockResolvedValue(undefined) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new StaffService(
    users as never,
    auth as never,
    {} as never,
    {} as never,
    audit as never,
  );
  return { service, users, auth, audit };
}

describe('StaffService.setActive (BF68 A3)', () => {
  it("deactivating blocks the account and ends that person's session at once", async () => {
    const { service, users, auth, audit } = setup([
      staffRow(ADMIN_ID, UserRole.ADMIN),
      staffRow(DESIGN_ID, UserRole.DESIGN),
    ]);
    const res = await service.setActive(DESIGN_ID, false, ADMIN_ID);
    expect(res.message).toBe('Account deactivated');
    expect(users.updateById).toHaveBeenCalledWith(
      DESIGN_ID,
      { accStatus: UserAccStatus.BLOCKED },
      ADMIN_ID,
      UserRole.ADMIN,
    );
    expect(auth.revokeSession).toHaveBeenCalledWith(DESIGN_ID);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ target: `staff:${DESIGN_ID}:status` }),
    );
  });

  it('reactivating does not touch a session', async () => {
    const { service, auth } = setup([
      staffRow(ADMIN_ID, UserRole.ADMIN),
      staffRow(DESIGN_ID, UserRole.DESIGN, UserAccStatus.BLOCKED),
    ]);
    await service.setActive(DESIGN_ID, true, ACTOR_ID);
    expect(auth.revokeSession).not.toHaveBeenCalled();
  });

  it('the last active Admin cannot be deactivated, and no session is ended', async () => {
    const { service, users, auth } = setup([
      staffRow(ADMIN_ID, UserRole.ADMIN),
      staffRow(DESIGN_ID, UserRole.DESIGN),
    ]);
    await expect(
      service.setActive(ADMIN_ID, false, OTHER_ADMIN_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users.updateById).not.toHaveBeenCalled();
    expect(auth.revokeSession).not.toHaveBeenCalled();
  });
});
