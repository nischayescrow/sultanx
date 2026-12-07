import { HttpException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ReportReason } from '../player-report/schemas/player-report.schema';
import { UserAccStatus } from '../user/schemas/user.schema';
import { DeleteAccReqStatus } from '../delete-acc-req/schema/delete-acc-req.schema';
import {
  ACCOUNT_NOT_ACTIVE,
  NOT_BLOCKED,
  SUSPENSION_TIMED,
  SuspensionService,
} from './suspension.service';
import { SuspensionStatus } from './types/support.types';

/** BF34a NEW-11 · ADM-17b Unblock (Nischay 2026-11-30 #2; reply #16). */
const CAPTAIN = '507f1f77bcf86cd799439011';
const PLAYER_ID = '1234567890';
const NOW = new Date('2026-11-30T10:00:00Z');
const DAY = 86_400_000;

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => undefined,
    (e: unknown) =>
      e instanceof HttpException
        ? (e.getResponse() as { code?: string }).code
        : 'not-http',
  );

const ban = (over: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(),
  caseNo: 'SX-BAN-30001',
  userId: new Types.ObjectId(CAPTAIN),
  reason: ReportReason.CHEATING,
  caseId: null,
  startsAt: NOW,
  endsAt: null,
  durationDays: null,
  status: SuspensionStatus.ACTIVE,
  appealTicketId: null,
  ...over,
});

describe('BF34a NEW-11 · SuspensionService.unblockPlayer', () => {
  const repo = {
    active: jest.fn(),
    findById: jest.fn(),
    close: jest.fn(),
  };
  const tickets = { findAppealOf: jest.fn() };
  const users = {
    updateById: jest.fn(),
    findPlayerByPlayerId: jest.fn(),
    findBlockState: jest.fn(),
    clearLegacyBan: jest.fn(),
  };
  const deletes = { findOpenByUserId: jest.fn() };
  let svc: SuspensionService;
  let closed: ReturnType<typeof ban> | null;

  beforeEach(() => {
    jest.clearAllMocks();
    closed = null;
    svc = new SuspensionService(
      repo as never,
      tickets as never,
      users as never,
      {} as never,
      {} as never,
      deletes as never,
      {} as never,
      { now: () => NOW } as never,
    );
    users.findPlayerByPlayerId.mockResolvedValue({ _id: CAPTAIN });
    users.findBlockState.mockResolvedValue({
      accStatus: UserAccStatus.BLOCKED,
      bannedAt: null,
      role: undefined,
    });
    users.clearLegacyBan.mockResolvedValue(false);
    deletes.findOpenByUserId.mockResolvedValue(null);
    repo.close.mockImplementation(
      async (id: Types.ObjectId, status: SuspensionStatus) => {
        closed = ban({ _id: id, status, liftedAt: NOW });
        return closed;
      },
    );
  });

  it('row 33: Unblock is filed under player:<Player ID>; a refusal files nothing', async () => {
    const audit = { record: jest.fn() };
    const audited = new SuspensionService(
      repo as never,
      tickets as never,
      users as never,
      {} as never,
      {} as never,
      deletes as never,
      {} as never,
      { now: () => NOW } as never,
      audit as never,
    );
    const row = ban();
    repo.active.mockResolvedValue(row);
    repo.findById.mockImplementation(async () => closed ?? row);
    await audited.unblockPlayer(PLAYER_ID);
    expect(audit.record).toHaveBeenCalledWith({
      target: `player:${PLAYER_ID}`,
    });

    audit.record.mockClear();
    repo.active.mockResolvedValue(null);
    users.findBlockState.mockResolvedValue({
      accStatus: UserAccStatus.ACTIVE,
      bannedAt: null,
    });
    expect(await codeOf(audited.unblockPlayer(PLAYER_ID))).toBe(NOT_BLOCKED);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('a ban (no end date): reversed, account active through updateById', async () => {
    const row = ban();
    repo.active.mockResolvedValue(row);
    repo.findById.mockImplementation(async () => closed ?? row);

    const { data } = await svc.unblockPlayer(PLAYER_ID);

    expect(repo.close).toHaveBeenCalledWith(
      row._id,
      SuspensionStatus.REVERSED,
      NOW,
    );
    expect(users.updateById).toHaveBeenCalledWith(CAPTAIN, {
      accStatus: UserAccStatus.ACTIVE,
    });
    expect(data).toMatchObject({
      player_id: PLAYER_ID,
      account_status: 'active',
      legacy_ban_cleared: false,
      suspension: { status: SuspensionStatus.REVERSED, ends_at: null },
    });
  });

  it('a legacy block with no case: bannedAt cleared, account active', async () => {
    repo.active.mockResolvedValue(null);
    users.findBlockState.mockResolvedValue({
      accStatus: UserAccStatus.BLOCKED,
      bannedAt: new Date('2026-09-01T00:00:00Z'),
    });
    users.clearLegacyBan.mockResolvedValue(true);

    const { data } = await svc.unblockPlayer(PLAYER_ID);

    expect(users.clearLegacyBan).toHaveBeenCalledWith(CAPTAIN);
    expect(users.updateById).toHaveBeenCalledWith(CAPTAIN, {
      accStatus: UserAccStatus.ACTIVE,
    });
    expect(repo.close).not.toHaveBeenCalled();
    expect(data).toEqual({
      player_id: PLAYER_ID,
      account_status: 'active',
      suspension: null,
      legacy_ban_cleared: true,
    });
  });

  it('a timed suspension is refused and nothing changes', async () => {
    repo.active.mockResolvedValue(
      ban({ endsAt: new Date(NOW.getTime() + 7 * DAY), durationDays: 7 }),
    );
    expect(await codeOf(svc.unblockPlayer(PLAYER_ID))).toBe(SUSPENSION_TIMED);
    expect(users.clearLegacyBan).not.toHaveBeenCalled();
    expect(users.updateById).not.toHaveBeenCalled();
    expect(repo.close).not.toHaveBeenCalled();
  });

  it('an active account is refused (NOT_BLOCKED)', async () => {
    repo.active.mockResolvedValue(null);
    users.findBlockState.mockResolvedValue({
      accStatus: UserAccStatus.ACTIVE,
      bannedAt: null,
    });
    expect(await codeOf(svc.unblockPlayer(PLAYER_ID))).toBe(NOT_BLOCKED);
    expect(users.updateById).not.toHaveBeenCalled();
  });

  it('an account being deleted is refused', async () => {
    repo.active.mockResolvedValue(ban());
    deletes.findOpenByUserId.mockResolvedValue({
      status: DeleteAccReqStatus.DELETING,
    });
    expect(await codeOf(svc.unblockPlayer(PLAYER_ID))).toBe(ACCOUNT_NOT_ACTIVE);
    expect(repo.close).not.toHaveBeenCalled();
  });

  it('an unknown or malformed Player ID is a 404', async () => {
    users.findPlayerByPlayerId.mockResolvedValue(null);
    expect(await codeOf(svc.unblockPlayer(PLAYER_ID))).toBe('PLAYER_NOT_FOUND');
    expect(await codeOf(svc.unblockPlayer('abc'))).toBe('PLAYER_NOT_FOUND');
  });
});
