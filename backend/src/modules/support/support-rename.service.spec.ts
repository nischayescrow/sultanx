import { ReportReason } from '../player-report/schemas/player-report.schema';
import { RenameCardSource } from '../rename-card/schemas/rename-card-credit.schema';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import {
  REASON_NOT_OFFENSIVE,
  SupportRenameService,
  TICKET_NOT_FOUND,
} from './support-rename.service';

describe('M21 · Rename Cards on the staff side (Customer Support #9)', () => {
  const CASE = '65c000000000000000000001';
  const PLAYER = '64b000000000000000000002';
  const STAFF = '64b000000000000000000009';
  const tickets = { findByNo: jest.fn() };
  const stack = { add: jest.fn(), undo: jest.fn(), count: jest.fn() };
  const reports = { openCase: jest.fn(), closeAsNameRemoved: jest.fn() };
  const users = { findLeanById: jest.fn(), removeUsername: jest.fn() };
  const auth = {
    getUserProviderTypes: jest.fn(),
    generateUniqueUserName: jest.fn(),
  };
  let service: SupportRenameService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new SupportRenameService(
      tickets as never,
      stack as never,
      reports as never,
      users as never,
      auth as never,
    );
    reports.openCase.mockResolvedValue({
      reportedId: PLAYER,
      reason: ReportReason.OFFENSIVE_PROFILE,
    });
    reports.closeAsNameRemoved.mockResolvedValue(undefined);
    users.findLeanById.mockResolvedValue({ firstName: 'BadName' });
    stack.add.mockResolvedValue(true);
    stack.undo.mockResolvedValue(undefined);
    auth.getUserProviderTypes.mockResolvedValue([AuthType.GOOGLE]);
    auth.generateUniqueUserName.mockResolvedValue('Player#1234567');
    users.removeUsername.mockResolvedValue({ data: {} });
    stack.count.mockResolvedValue(2);
  });

  describe('ADM-18b Remove Username', () => {
    it('only for Offensive Username/Profile cases; nothing written otherwise', async () => {
      reports.openCase.mockResolvedValue({
        reportedId: PLAYER,
        reason: ReportReason.HARASSMENT,
      });
      await expect(
        service.removeUsernameFromCase(CASE, STAFF, null),
      ).rejects.toMatchObject({ response: { code: REASON_NOT_OFFENSIVE } });
      expect(stack.add).not.toHaveBeenCalled();
      expect(users.removeUsername).not.toHaveBeenCalled();
    });

    it('generated name + 1 free card + case closed as Name removed', async () => {
      const res = await service.removeUsernameFromCase(CASE, STAFF, 'slur');
      expect(stack.add).toHaveBeenCalledWith({
        userId: PLAYER,
        qty: 1,
        source: RenameCardSource.MODERATION,
        ref: `moderation:${CASE}`,
        staffId: STAFF,
      });
      // A linked account gets the no-provider-name format (Authentication #21).
      expect(auth.generateUniqueUserName).toHaveBeenCalledWith(
        AuthType.GOOGLE,
        null,
      );
      expect(users.removeUsername).toHaveBeenCalledWith(
        PLAYER,
        'BadName',
        'Player#1234567',
      );
      expect(reports.closeAsNameRemoved).toHaveBeenCalledWith(
        CASE,
        STAFF,
        'slur',
      );
      expect(res.data).toEqual({
        case_id: CASE,
        username: 'Player#1234567',
        rename_cards: 2,
      });
    });

    it('a guest gets a Guest# name', async () => {
      auth.getUserProviderTypes.mockResolvedValue([AuthType.GUEST]);
      await service.removeUsernameFromCase(CASE, STAFF, null);
      expect(auth.generateUniqueUserName).toHaveBeenCalledWith(
        AuthType.GUEST,
        null,
      );
    });

    it('two staff at once: the second finds the card already added and stops', async () => {
      stack.add.mockResolvedValue(false);
      await expect(
        service.removeUsernameFromCase(CASE, STAFF, null),
      ).rejects.toMatchObject({ response: { code: 'CASE_NOT_OPEN' } });
      expect(users.removeUsername).not.toHaveBeenCalled();
    });

    it('a failed rename takes the card back and leaves the case open', async () => {
      users.removeUsername.mockRejectedValue(new Error('db down'));
      await expect(
        service.removeUsernameFromCase(CASE, STAFF, null),
      ).rejects.toThrow('db down');
      expect(stack.undo).toHaveBeenCalledWith(`moderation:${CASE}`);
      expect(reports.closeAsNameRemoved).not.toHaveBeenCalled();
    });

    it('a case closed in between still returns the new name', async () => {
      reports.closeAsNameRemoved.mockRejectedValue(new Error('closed'));
      const res = await service.removeUsernameFromCase(CASE, STAFF, null);
      expect(res.data.username).toBe('Player#1234567');
      expect(stack.undo).not.toHaveBeenCalled();
    });
  });

  describe('ADM-21b Grant Rename Card', () => {
    it('one card to the ticket Captain, once per click key', async () => {
      tickets.findByNo.mockResolvedValue({ userId: PLAYER });
      const res = await service.grantFromTicket('SX-1001', STAFF, 'click-0001');
      expect(stack.add).toHaveBeenCalledWith({
        userId: PLAYER,
        qty: 1,
        source: RenameCardSource.SUPPORT,
        ref: 'support:SX-1001:click-0001',
        staffId: STAFF,
      });
      expect(res.data).toEqual({
        ticket_no: 'SX-1001',
        granted: true,
        rename_cards: 2,
      });
    });

    it('unknown ticket: 404, nothing granted', async () => {
      tickets.findByNo.mockResolvedValue(null);
      await expect(
        service.grantFromTicket('SX-0', STAFF, 'click-0001'),
      ).rejects.toMatchObject({ response: { code: TICKET_NOT_FOUND } });
      expect(stack.add).not.toHaveBeenCalled();
    });
  });
});
