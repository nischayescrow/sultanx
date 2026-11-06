import { HttpException } from '@nestjs/common';
import { FriendsService, MAX_PENDING_IN, MAX_PENDING_OUT } from './friends.service';
import { FriendReqStatus } from './schemas/friend-req.schema';
import { MAX_FRIENDS } from './friend-req.service';

/**
 * Friend System rules (FINAL 2026-10-20) on `FriendsService` (M10):
 * R1/R2/R4/R11 search, R6 silent reject, R8 caps + expiry, R9 mutual,
 * R10 duplicates, R12 200 cap, R14 sort, R21–R23 block.
 */
const ME = '507f1f77bcf86cd799439011';
const THEM = '507f1f77bcf86cd799439012';
const THEM_PID = '4829105736';
const REQ = '507f1f77bcf86cd7994390aa';
const NOW = new Date('2026-10-26T10:00:00Z');

const card = (id: string, name: string) => ({
  card: {
    player_id: id === ME ? '1111111111' : THEM_PID,
    username: name,
    photo_id: 0,
    photo_frame_id: 0,
    name_frame_id: 0,
    level: 5,
    rank: { rank_id: 6, name: 'Salik', sub_tier: 0 },
    crew_tag: null,
  },
  raw: { live_status: 0 },
});

function codeOf(err: unknown): string | undefined {
  return err instanceof HttpException
    ? (err.getResponse() as { code?: string }).code
    : undefined;
}

async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(codeOf(err)).toBe(code);
}

describe('FriendsService (M10 Friend System rules)', () => {
  let svc: FriendsService;
  const repo = {
    findBetween: jest.fn(),
    findRelations: jest.fn(),
    countAcceptedFriends: jest.fn(),
    countOutgoing: jest.fn(),
    countIncoming: jest.fn(),
    createPending: jest.fn(),
    acceptIfStatus: jest.fn(),
    rejectIfPending: jest.fn(),
    deleteIfStatus: jest.fn(),
    findById: jest.fn(),
    listIncoming: jest.fn(),
    listOutgoing: jest.fn(),
  };
  const legacy = {
    getAllFriendIds: jest.fn(),
    invalidateFriendReqCaches: jest.fn(),
    emitRequestReceived: jest.fn(),
  };
  const cards = { cards: jest.fn() };
  const users = {
    findUserByPlayerId: jest.fn(),
    findActiveByUsername: jest.fn(),
    findStatusByPlayerId: jest.fn(),
    findLeanById: jest.fn(),
    getPlayerIdByUserId: jest.fn(),
  };
  const blocks = {
    isBlockedBy: jest.fn(),
    hasBlocked: jest.fn(),
    listBlocked: jest.fn(),
    listBlockers: jest.fn(),
    add: jest.fn(),
    remove: jest.fn(),
  };
  const recent = { listOwnRows: jest.fn() };
  const sockets = {
    emitToUser: jest.fn(),
    emitFriendshipAccepted: jest.fn(),
    emitUnfriend: jest.fn(),
    emitFriendshipRemoved: jest.fn(),
  };
  const redis = { getConnectedUserIds: jest.fn() };
  const gameModes = { findById: jest.fn() };
  const i18n = { translateByI18: jest.fn((k: string) => k) };
  const gameSettings = { getUserLang: jest.fn() };
  const clock = { now: jest.fn(() => NOW) };

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new FriendsService(
      repo as never,
      legacy as never,
      cards as never,
      users as never,
      blocks as never,
      recent as never,
      sockets as never,
      redis as never,
      gameModes as never,
      i18n as never,
      gameSettings as never,
      clock as never,
    );
    users.findUserByPlayerId.mockResolvedValue({ _id: THEM });
    users.findActiveByUsername.mockResolvedValue({ _id: THEM });
    users.findStatusByPlayerId.mockResolvedValue({ id: THEM, accStatus: 1 });
    users.findLeanById.mockResolvedValue({ firstName: 'Zain' });
    users.getPlayerIdByUserId.mockResolvedValue(THEM_PID);
    blocks.isBlockedBy.mockResolvedValue(false);
    blocks.hasBlocked.mockResolvedValue(false);
    blocks.listBlocked.mockResolvedValue([]);
    blocks.listBlockers.mockResolvedValue([]);
    blocks.add.mockResolvedValue(true);
    repo.findBetween.mockResolvedValue([]);
    repo.findRelations.mockResolvedValue([]);
    repo.countAcceptedFriends.mockResolvedValue(0);
    repo.countOutgoing.mockResolvedValue(0);
    repo.countIncoming.mockResolvedValue(0);
    repo.createPending.mockResolvedValue({ _id: REQ });
    legacy.invalidateFriendReqCaches.mockResolvedValue(undefined);
    legacy.emitRequestReceived.mockResolvedValue(undefined);
    sockets.emitFriendshipAccepted.mockResolvedValue(undefined);
    sockets.emitUnfriend.mockResolvedValue(undefined);
    sockets.emitFriendshipRemoved.mockResolvedValue(undefined);
    cards.cards.mockImplementation((_v: string, ids: string[]) =>
      Promise.resolve(new Map(ids.map((id) => [id, card(id, `p${id.slice(-2)}`)]))),
    );
  });

  describe('search (R1–R4, R11, R22)', () => {
    it('exact 10-digit Player ID looks up by id; text looks up the Username', async () => {
      await svc.search(ME, THEM_PID);
      expect(users.findUserByPlayerId).toHaveBeenCalledWith(THEM_PID, { _id: 1 });
      await svc.search(ME, '  ZainDrift ');
      expect(users.findActiveByUsername).toHaveBeenCalledWith('ZainDrift', { _id: 1 });
    });

    it('returns the card with its relation', async () => {
      repo.findRelations.mockResolvedValue([
        { senderId: ME, receiverId: THEM, status: FriendReqStatus.PENDING },
      ]);
      const res = await svc.search(ME, 'ZainDrift');
      expect(res.data?.player.player_id).toBe(THEM_PID);
      expect(res.data?.relation).toBe('pending_out');
    });

    it('yourself, unknown and players who blocked you read as no player found', async () => {
      users.findActiveByUsername.mockResolvedValueOnce({ _id: ME });
      expect((await svc.search(ME, 'me')).data).toBeNull();
      users.findActiveByUsername.mockResolvedValueOnce(null);
      expect((await svc.search(ME, 'nobody')).data).toBeNull();
      blocks.isBlockedBy.mockResolvedValueOnce(true);
      expect((await svc.search(ME, 'ZainDrift')).data).toBeNull();
    });

    it('a player you blocked still appears, marked blocked (GDD direction only)', async () => {
      blocks.listBlocked.mockResolvedValue([THEM]);
      const res = await svc.search(ME, 'ZainDrift');
      expect(res.data?.relation).toBe('blocked');
    });

    it('a silently rejected request still reads Pending to the sender', async () => {
      repo.findRelations.mockResolvedValue([
        { senderId: ME, receiverId: THEM, status: FriendReqStatus.REJECTED },
      ]);
      expect((await svc.search(ME, 'ZainDrift')).data?.relation).toBe('pending_out');
    });
  });

  describe('send (R5, R8–R12, R22)', () => {
    it('creates a pending request with a 30-day expiry and emits it to the receiver', async () => {
      const res = await svc.send(ME, THEM_PID);
      expect(res.data).toEqual({
        status: 'pending',
        request_id: REQ,
        player_id: THEM_PID,
      });
      const expires = repo.createPending.mock.calls[0][2] as Date;
      expect(expires.getTime() - NOW.getTime()).toBe(30 * 24 * 3600 * 1000);
      expect(legacy.emitRequestReceived).toHaveBeenCalledWith(REQ, ME, THEM);
    });

    it.each([
      ['unknown player', () => users.findUserByPlayerId.mockResolvedValue(null), 'PLAYER_NOT_FOUND'],
      ['yourself', () => users.findUserByPlayerId.mockResolvedValue({ _id: ME }), 'FRIEND_SELF'],
      ['they blocked you (silent)', () => blocks.isBlockedBy.mockResolvedValue(true), 'PLAYER_NOT_FOUND'],
      ['you blocked them', () => blocks.hasBlocked.mockResolvedValue(true), 'BLOCKED_BY_YOU'],
      [
        'already friends',
        () =>
          repo.findBetween.mockResolvedValue([
            { _id: REQ, senderId: THEM, receiverId: ME, status: FriendReqStatus.ACCEPTED },
          ]),
        'ALREADY_FRIENDS',
      ],
      [
        'already sent',
        () =>
          repo.findBetween.mockResolvedValue([
            { _id: REQ, senderId: ME, receiverId: THEM, status: FriendReqStatus.PENDING },
          ]),
        'REQUEST_PENDING',
      ],
      ['you have 200 friends', () => repo.countAcceptedFriends.mockResolvedValueOnce(MAX_FRIENDS), 'FRIEND_CAP'],
      [
        'they have 200 friends',
        () => repo.countAcceptedFriends.mockResolvedValueOnce(3).mockResolvedValueOnce(MAX_FRIENDS),
        'FRIEND_CAP_OTHER',
      ],
      ['you have 50 outgoing', () => repo.countOutgoing.mockResolvedValue(MAX_PENDING_OUT), 'PENDING_OUT_FULL'],
      ['they have 50 incoming', () => repo.countIncoming.mockResolvedValue(MAX_PENDING_IN), 'PENDING_IN_FULL'],
    ])('refuses: %s', async (_name, arrange, code) => {
      arrange();
      await expectCode(svc.send(ME, THEM_PID), code);
      expect(repo.createPending).not.toHaveBeenCalled();
    });

    it.each([
      [FriendReqStatus.ACCEPTED, THEM, 'ALREADY_FRIENDS', 'friends'],
      [FriendReqStatus.PENDING, ME, 'REQUEST_PENDING', 'pending_out'],
      [FriendReqStatus.REJECTED, ME, 'REQUEST_PENDING', 'pending_out'],
    ])('a repeat request (%s) answers its code with the current relation (R10)', async (status, sender, code, relation) => {
      repo.findBetween.mockResolvedValue([
        { _id: REQ, senderId: sender, receiverId: sender === ME ? THEM : ME, status },
      ]);
      const err = await svc.send(ME, THEM_PID).catch((e) => e);
      expect(err.getStatus()).toBe(409);
      expect(err.getResponse()).toMatchObject({ code, relation });
      expect(repo.createPending).not.toHaveBeenCalled();
    });

    it('a double tap that races past the check is refused by the unique index (REQUEST_PENDING)', async () => {
      repo.createPending.mockRejectedValue({ code: 11000 });
      const err = await svc.send(ME, THEM_PID).catch((e) => e);
      expect(err.getResponse()).toMatchObject({ code: 'REQUEST_PENDING', relation: 'pending_out' });
    });

    it('49 outgoing still sends (the 51st is the one refused)', async () => {
      repo.countOutgoing.mockResolvedValue(MAX_PENDING_OUT - 1);
      await expect(svc.send(ME, THEM_PID)).resolves.toBeDefined();
    });

    it('mutual request: their pending request is accepted and you become friends (R9)', async () => {
      repo.findBetween.mockResolvedValue([
        { _id: REQ, senderId: THEM, receiverId: ME, status: FriendReqStatus.PENDING },
      ]);
      repo.acceptIfStatus.mockResolvedValue({ _id: REQ });
      const res = await svc.send(ME, THEM_PID);
      expect(res.data.status).toBe('friends');
      expect(repo.createPending).not.toHaveBeenCalled();
      expect(sockets.emitFriendshipAccepted).toHaveBeenCalledWith(THEM, ME);
    });
  });

  describe('accept / reject / cancel', () => {
    const incoming = {
      _id: REQ,
      senderId: THEM,
      receiverId: ME,
      status: FriendReqStatus.PENDING,
      expiresAt: new Date(NOW.getTime() + 1000),
    };

    it('accept makes friends and updates both lists live', async () => {
      repo.findById.mockResolvedValue(incoming);
      repo.acceptIfStatus.mockResolvedValue({ _id: REQ });
      const res = await svc.accept(ME, REQ);
      expect(res.data.player_id).toBe(THEM_PID);
      expect(sockets.emitToUser).toHaveBeenCalledWith(THEM, 'friend:request:updated', {
        request_id: REQ,
        state: 'accepted',
      });
      expect(sockets.emitToUser).toHaveBeenCalledWith(ME, 'friend:request:updated', {
        request_id: REQ,
        state: 'accepted',
      });
    });

    it('accept at 200 friends is refused (SOC-09o)', async () => {
      repo.findById.mockResolvedValue(incoming);
      repo.countAcceptedFriends.mockResolvedValueOnce(MAX_FRIENDS);
      await expectCode(svc.accept(ME, REQ), 'FRIEND_CAP');
      expect(repo.acceptIfStatus).not.toHaveBeenCalled();
    });

    it('only the receiver can answer; expired requests are gone', async () => {
      repo.findById.mockResolvedValue({ ...incoming, receiverId: THEM, senderId: ME });
      await expectCode(svc.accept(ME, REQ), 'FRIEND_REQUEST_FORBIDDEN');
      repo.findById.mockResolvedValue({ ...incoming, expiresAt: new Date(NOW.getTime() - 1) });
      await expectCode(svc.reject(ME, REQ), 'REQUEST_NOT_FOUND');
    });

    it('reject is silent: only the rejecter hears about it (R6)', async () => {
      repo.findById.mockResolvedValue(incoming);
      repo.rejectIfPending.mockResolvedValue({ _id: REQ });
      await svc.reject(ME, REQ);
      expect(sockets.emitToUser).toHaveBeenCalledTimes(1);
      expect(sockets.emitToUser).toHaveBeenCalledWith(ME, 'friend:request:updated', {
        request_id: REQ,
        state: 'rejected',
      });
    });

    it('cancel removes your request from the receiver list too', async () => {
      repo.findById.mockResolvedValue({ ...incoming, senderId: ME, receiverId: THEM });
      repo.deleteIfStatus.mockResolvedValue({ status: FriendReqStatus.PENDING });
      await svc.cancel(ME, REQ);
      expect(sockets.emitToUser).toHaveBeenCalledWith(THEM, 'friend:request:updated', {
        request_id: REQ,
        state: 'cancelled',
      });
    });

    it('cancelling a silently rejected request tells nobody else', async () => {
      repo.findById.mockResolvedValue({
        ...incoming,
        senderId: ME,
        receiverId: THEM,
        status: FriendReqStatus.REJECTED,
      });
      repo.deleteIfStatus.mockResolvedValue({ status: FriendReqStatus.REJECTED });
      await svc.cancel(ME, REQ);
      expect(sockets.emitToUser).toHaveBeenCalledTimes(1);
      expect(sockets.emitToUser).toHaveBeenCalledWith(ME, expect.any(String), expect.anything());
    });
  });

  describe('block (R21–R23)', () => {
    it('ends the friendship and stores the block', async () => {
      const row = { _id: REQ, senderId: THEM, receiverId: ME, status: FriendReqStatus.ACCEPTED };
      repo.findBetween.mockResolvedValue([row]);
      repo.deleteIfStatus.mockResolvedValue(row);
      await svc.block(ME, THEM_PID);
      expect(blocks.add).toHaveBeenCalledWith(ME, THEM);
      expect(repo.deleteIfStatus).toHaveBeenCalledWith(REQ, [FriendReqStatus.ACCEPTED]);
      expect(sockets.emitFriendshipRemoved).toHaveBeenCalledWith(ME, THEM);
    });

    it("turns their pending request into a silent reject (they aren't told)", async () => {
      repo.findBetween.mockResolvedValue([
        { _id: REQ, senderId: THEM, receiverId: ME, status: FriendReqStatus.PENDING },
      ]);
      await svc.block(ME, THEM_PID);
      expect(repo.rejectIfPending).toHaveBeenCalledWith(REQ);
      expect(sockets.emitToUser).not.toHaveBeenCalledWith(THEM, expect.anything(), expect.anything());
    });

    it('cannot block yourself', async () => {
      users.findStatusByPlayerId.mockResolvedValue({ id: ME, accStatus: 1 });
      await expectCode(svc.block(ME, '1111111111'), 'BLOCK_SELF');
    });
  });

  describe('hiddenAmong (G07, Chat #16 / #26: Emoji and voice hidden both ways)', () => {
    const X = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    const Y = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    const Z = 'cccccccccccccccccccccccc';

    it('returns roster ids blocked either way, no direction, in asked order', async () => {
      blocks.listBlocked.mockResolvedValue([Y]);
      blocks.listBlockers.mockResolvedValue([X, 'dddddddddddddddddddddddd']);
      const r = await svc.hiddenAmong(ME, [Z, Y.toUpperCase(), X, X]);
      expect(r.data.ids).toEqual([Y, X]);
      expect(blocks.listBlocked).toHaveBeenCalledWith(ME);
      expect(blocks.listBlockers).toHaveBeenCalledWith(ME);
    });

    it('nothing blocked: empty list; never lists the caller', async () => {
      expect((await svc.hiddenAmong(ME, [X, ME])).data.ids).toEqual([]);
    });
  });

  describe('lists', () => {
    it('friends: online first, then A–Z (R14), with the counts', async () => {
      const ids = ['a1', 'b2', 'c3'].map((s) => `507f1f77bcf86cd7994390${s}`);
      legacy.getAllFriendIds.mockResolvedValue(ids);
      redis.getConnectedUserIds.mockResolvedValue([ids[2]]);
      const names: Record<string, string> = { [ids[0]]: 'zed', [ids[1]]: 'Amy', [ids[2]]: 'mo' };
      cards.cards.mockResolvedValue(
        new Map(ids.map((id) => [id, { ...card(id, names[id]), card: { ...card(id, names[id]).card, username: names[id] } }])),
      );
      repo.countIncoming.mockResolvedValue(2);
      const { data } = await svc.list(ME);
      expect(data.friends.map((f) => f.username)).toEqual(['mo', 'Amy', 'zed']);
      expect(data.friends[0]).toMatchObject({ online: true, live_status: 1 });
      expect(data).toMatchObject({ count: 3, cap: 200, online_count: 1, incoming_count: 2 });
    });

    it('recent: hides players you blocked and shows mode + relation', async () => {
      const other2 = '507f1f77bcf86cd7994390ff';
      recent.listOwnRows.mockResolvedValue([
        { recentPlayerId: THEM, metAt: NOW, gameModeId: 'm1' },
        { recentPlayerId: other2, metAt: NOW, gameModeId: null },
      ]);
      blocks.listBlocked.mockResolvedValue([other2]);
      gameModes.findById.mockResolvedValue({
        data: { code: 'drift_duel', name: { en: 'Drift Duel' }, identity: 'DriftDual' },
      });
      repo.findRelations.mockResolvedValue([
        { senderId: THEM, receiverId: ME, status: FriendReqStatus.ACCEPTED },
      ]);
      const res = await svc.recentPlayers(ME);
      expect(res.total).toBe(1);
      expect(res.data[0]).toMatchObject({
        mode: { code: 'drift_duel', name: 'Drift Duel' },
        relation: 'friends',
      });
      expect(res.data[0]).not.toHaveProperty('met_at');
    });
  });
});
