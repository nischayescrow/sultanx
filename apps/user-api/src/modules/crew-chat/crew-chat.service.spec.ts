import { BadRequestException } from '@nestjs/common';
import { CrewChatService } from './crew-chat.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import {
  CrewChatEvent,
  CrewChatKind,
} from './schemas/crew-chat-message.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { CHAT_FILTER_DEFAULTS } from '../config/keys/chat-filter.schema';

describe('CrewChatService', () => {
  const repo = {
    insert: jest.fn(),
    insertSystem: jest.fn(),
    insertOriginal: jest.fn(),
    findPage: jest.fn(),
    deleteByCrewId: jest.fn(),
    deleteByUserId: jest.fn(),
  };
  const crewMembers = {
    findByUserId: jest.fn(),
    findCrewIdByUserId: jest.fn(),
    findByUserIds: jest.fn(),
    listMemberUserIds: jest.fn(),
  };
  const blocks = {
    listBlocked: jest.fn(),
    listBlockers: jest.fn(),
  };
  const users = {
    getProfilesByMongoUserId: jest.fn(),
  };
  const gameSettings = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };
  const localization = {
    translateByI18: jest.fn((key: string) => key),
  };
  const redis = { tryLock: jest.fn() };
  const sockets = { emitToUser: jest.fn() };
  const config = { get: jest.fn() };

  const service = new CrewChatService(
    repo as never,
    crewMembers as never,
    blocks as never,
    users as never,
    gameSettings as never,
    localization as never,
    redis as never,
    sockets as never,
    config as never,
  );

  const profile = (id: string, name: string) => ({
    id,
    first_name: name,
    avatar_id: 3,
    equipped_avatarFrame: 2,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    gameSettings.getUserLang.mockResolvedValue(Language.ENGLISH);
    localization.translateByI18.mockImplementation((key: string) => key);
    crewMembers.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      userId: 'me',
      role: CrewRole.OFFICER,
    });
    crewMembers.listMemberUserIds.mockResolvedValue([
      'me',
      'friend',
      'blocked-by-me',
      'blocker',
    ]);
    blocks.listBlocked.mockResolvedValue(['blocked-by-me']);
    blocks.listBlockers.mockResolvedValue(['blocker']);
    users.getProfilesByMongoUserId.mockResolvedValue(
      new Map([['me', profile('PLR1', 'Habeeb')]]),
    );
    redis.tryLock.mockResolvedValue(true);
    config.get.mockResolvedValue(CHAT_FILTER_DEFAULTS);
    repo.insert.mockImplementation((data: Record<string, unknown>) =>
      Promise.resolve({
        ...data,
        _id: 'msg-1',
        createdAt: new Date('2026-11-02T10:00:00.000Z'),
      }),
    );
  });

  describe('send', () => {
    it('stores masked text, keeps the original for review, and delivers to unblocked members', async () => {
      const ack = await service.send('me', {
        text: 'nice drift you shit',
        clientId: 'c-1',
      });

      expect(repo.insert).toHaveBeenCalledWith({
        crewId: 'crew-1',
        userId: 'me',
        kind: CrewChatKind.TEXT,
        text: 'nice drift you ****',
        sticker: null,
        masked: true,
      });
      expect(repo.insertOriginal).toHaveBeenCalledWith(
        'msg-1',
        'crew-1',
        'me',
        'nice drift you shit',
      );
      expect(sockets.emitToUser).toHaveBeenCalledTimes(1);
      expect(sockets.emitToUser).toHaveBeenCalledWith(
        'friend',
        'crew:chat:message',
        expect.objectContaining({
          text: 'nice drift you ****',
          isMe: false,
          sender: {
            id: 'PLR1',
            first_name: 'Habeeb',
            avatar_id: 3,
            photo_id: 3,
            photo_frame_id: 2, // legacy frame on the read (no UI 2 id)
            equipped_avatarFrame: 2,
            role: CrewRole.OFFICER,
          },
        }),
      );
      expect(ack).toMatchObject({
        ok: true,
        clientId: 'c-1',
        message: { id: 'msg-1', isMe: true, text: 'nice drift you ****' },
      });
    });

    it('filters with the live chat_filter word lists', async () => {
      config.get.mockResolvedValue({
        exact: ['gg'],
        contains: [],
        no_merge: [],
      });

      await service.send('me', { text: 'gg you shit' });

      expect(config.get).toHaveBeenCalledWith('chat_filter');
      expect(repo.insert).toHaveBeenCalledWith(
        expect.objectContaining({ text: '** you shit', masked: true }),
      );
    });

    it('does not keep an original for clean text', async () => {
      await service.send('me', { text: 'gg' });

      expect(repo.insertOriginal).not.toHaveBeenCalled();
    });

    it('rate-limits to one message per 2 seconds', async () => {
      redis.tryLock.mockResolvedValue(false);

      const ack = await service.send('me', { text: 'again', clientId: 'c-2' });

      expect(redis.tryLock).toHaveBeenCalledWith(
        'crew_chat:rate:me',
        expect.any(String),
        2000,
      );
      expect(ack).toEqual({
        ok: false,
        clientId: 'c-2',
        code: 'RATE_LIMITED',
        message: 'common.CrewChatTooFast',
      });
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('stores and delivers text with keyboard emoji unchanged', async () => {
      const text = 'GG 🔥🏎️ nice drift 👍🏽 👨‍👩‍👧 🇦🇪 ❤️';

      const ack = await service.send('me', { text, clientId: 'c-3' });

      expect(repo.insert).toHaveBeenCalledWith({
        crewId: 'crew-1',
        userId: 'me',
        kind: CrewChatKind.TEXT,
        text,
        sticker: null,
        masked: false,
      });
      expect(sockets.emitToUser).toHaveBeenCalledWith(
        'friend',
        'crew:chat:message',
        expect.objectContaining({
          kind: CrewChatKind.TEXT,
          text,
          sticker: null,
        }),
      );
      expect(ack).toMatchObject({
        ok: true,
        clientId: 'c-3',
        message: { text },
      });
    });

    it('masks a blocked word next to emoji and keeps the emoji', async () => {
      await service.send('me', { text: '😡shit👍🏽' });

      expect(repo.insert).toHaveBeenCalledWith(
        expect.objectContaining({ text: '😡****👍🏽', masked: true }),
      );
    });

    it('counts one keyboard emoji as one character (skin tone, ZWJ, flag)', async () => {
      // 200 characters as shown, far more UTF-16 units: allowed
      const atLimit = '👨‍👩‍👧'.repeat(100) + '👍🏽'.repeat(50) + '🇦🇪'.repeat(50);
      await expect(
        service.send('me', { text: atLimit }),
      ).resolves.toMatchObject({ ok: true });

      const over = await service.send('me', { text: atLimit + '🔥' });
      expect(over).toMatchObject({ ok: false, code: 'TOO_LONG' });
    });

    it('keeps the rate limit for emoji messages', async () => {
      redis.tryLock.mockResolvedValue(false);

      const ack = await service.send('me', { text: '🔥' });

      expect(ack).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it.each([
      ['NOT_IN_CREW', null, { text: 'hi' }],
      ['EMPTY', undefined, { text: '   ' }],
      ['EMPTY', undefined, {}],
      ['TOO_LONG', undefined, { text: 'a'.repeat(201) }],
      // No Stickers in Crew Chat (Chat System #3, #10, #14), with or without text
      ['NO_STICKERS', undefined, { sticker: '7' }],
      ['NO_STICKERS', undefined, { sticker: 'STK-001' }],
      ['NO_STICKERS', undefined, { text: 'hi', sticker: 'STK-S01' }],
    ])('rejects %s', async (code, membership, dto) => {
      if (membership === null) crewMembers.findByUserId.mockResolvedValue(null);

      const ack = await service.send('me', dto);

      expect(ack).toMatchObject({ ok: false, code });
      expect(repo.insert).not.toHaveBeenCalled();
      expect(sockets.emitToUser).not.toHaveBeenCalled();
      expect(redis.tryLock).not.toHaveBeenCalled();
    });
  });

  describe('history', () => {
    it('returns 30 days without blocked players either way, newest first', async () => {
      crewMembers.findCrewIdByUserId.mockResolvedValue('crew-1');
      repo.findPage.mockResolvedValue([
        {
          _id: 'm2',
          userId: 'friend',
          kind: CrewChatKind.TEXT,
          text: 'second',
          sticker: null,
          createdAt: new Date('2026-11-02T10:01:00.000Z'),
        },
        {
          _id: 'm1',
          userId: 'me',
          kind: CrewChatKind.TEXT,
          text: 'first',
          sticker: null,
          createdAt: new Date('2026-11-02T10:00:00.000Z'),
        },
        {
          _id: 'm0',
          userId: null,
          kind: CrewChatKind.TEXT,
          text: 'older',
          sticker: null,
          createdAt: new Date('2026-11-02T09:00:00.000Z'),
        },
      ]);
      users.getProfilesByMongoUserId.mockResolvedValue(
        new Map([
          ['me', profile('PLR1', 'Habeeb')],
          ['friend', profile('PLR2', 'Aisha')],
        ]),
      );
      crewMembers.findByUserIds.mockResolvedValue([
        { crewId: 'crew-1', userId: 'me', role: CrewRole.OFFICER },
        { crewId: 'crew-1', userId: 'friend', role: CrewRole.MEMBER },
      ]);

      const { data } = await service.history('me', undefined, 2);

      const query = repo.findPage.mock.calls[0][0];
      expect(query.crewId).toBe('crew-1');
      expect(query.hideUserIds.sort()).toEqual(['blocked-by-me', 'blocker']);
      expect(query.limit).toBe(3);
      expect(
        Math.round(
          (query.before.getTime() - query.since.getTime()) / 86_400_000,
        ),
      ).toBe(30);
      expect(data.hasMore).toBe(true);
      expect(data.retentionDays).toBe(30);
      expect(data.messages.map((m) => [m.id, m.isMe, m.sender?.role])).toEqual([
        ['m2', false, CrewRole.MEMBER],
        ['m1', true, CrewRole.OFFICER],
      ]);
    });

    it('still returns an old sticker message as stored (the client shows it)', async () => {
      crewMembers.findCrewIdByUserId.mockResolvedValue('crew-1');
      repo.findPage.mockResolvedValue([
        {
          _id: 'old',
          userId: 'friend',
          kind: CrewChatKind.STICKER,
          text: null,
          sticker: '7',
          createdAt: new Date('2026-11-10T10:00:00.000Z'),
        },
      ]);
      users.getProfilesByMongoUserId.mockResolvedValue(
        new Map([['friend', profile('PLR2', 'Aisha')]]),
      );
      crewMembers.findByUserIds.mockResolvedValue([
        { crewId: 'crew-1', userId: 'friend', role: CrewRole.MEMBER },
      ]);

      const { data } = await service.history('me');

      expect(data.messages).toEqual([
        expect.objectContaining({
          id: 'old',
          kind: CrewChatKind.STICKER,
          text: null,
          sticker: '7',
          isMe: false,
        }),
      ]);
    });

    it('rejects a player with no crew', async () => {
      crewMembers.findCrewIdByUserId.mockResolvedValue(null);

      await expect(service.history('me')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('crew renamed line (Crew System #19)', () => {
    const row = {
      _id: 'sys-1',
      crewId: 'crew-1',
      userId: null,
      kind: CrewChatKind.SYSTEM,
      text: 'Crew renamed to Oasis Riders',
      sticker: null,
      masked: false,
      event: CrewChatEvent.CREW_RENAMED,
      vars: { name: 'Oasis Riders' },
      createdAt: new Date('2026-11-24T10:00:00.000Z'),
    };

    beforeEach(() => {
      localization.translateByI18.mockImplementation(
        (_key: string, _lang: unknown, vars?: { name?: string }) =>
          `Crew renamed to ${vars?.name ?? ''}`,
      );
      repo.insertSystem.mockResolvedValue(row);
    });

    it('stores one system line with no sender and sends it to every member', async () => {
      await service.postRenamed('crew-1', 'Oasis Riders');

      expect(repo.insertSystem).toHaveBeenCalledWith(
        'crew-1',
        CrewChatEvent.CREW_RENAMED,
        'Crew renamed to Oasis Riders',
        { name: 'Oasis Riders' },
      );
      // A Block never hides it: blocked players and blockers get it too.
      expect(sockets.emitToUser).toHaveBeenCalledTimes(4);
      expect(sockets.emitToUser).toHaveBeenCalledWith(
        'blocker',
        'crew:chat:message',
        expect.objectContaining({
          id: 'sys-1',
          kind: CrewChatKind.SYSTEM,
          text: 'Crew renamed to Oasis Riders',
          event: CrewChatEvent.CREW_RENAMED,
          vars: { name: 'Oasis Riders' },
          isMe: false,
          sender: null,
        }),
      );
    });

    it('no push: nothing but the chat socket', async () => {
      await service.postRenamed('crew-1', 'Oasis Riders');

      for (const call of sockets.emitToUser.mock.calls) {
        expect(call[1]).toBe('crew:chat:message');
      }
    });

    it('history shows the line with its event; text rows have no event', async () => {
      crewMembers.findCrewIdByUserId.mockResolvedValue('crew-1');
      repo.findPage.mockResolvedValue([
        row,
        {
          _id: 'm1',
          userId: 'me',
          kind: CrewChatKind.TEXT,
          text: 'hi',
          sticker: null,
          createdAt: new Date('2026-11-24T09:00:00.000Z'),
        },
      ]);
      crewMembers.findByUserIds.mockResolvedValue([
        { crewId: 'crew-1', userId: 'me', role: CrewRole.OFFICER },
      ]);

      const { data } = await service.history('me');

      const [system, text] = data.messages;
      expect(system).toMatchObject({
        kind: CrewChatKind.SYSTEM,
        event: CrewChatEvent.CREW_RENAMED,
        vars: { name: 'Oasis Riders' },
        sender: null,
      });
      expect(text).not.toHaveProperty('event');
      expect(text).not.toHaveProperty('vars');
    });
  });

  describe('account deletion', () => {
    it('deletes the player chat text (OI-019, Legal Rule 3)', async () => {
      await service.purgeUser('me');

      expect(repo.deleteByUserId).toHaveBeenCalledWith('me');
    });
  });
});
