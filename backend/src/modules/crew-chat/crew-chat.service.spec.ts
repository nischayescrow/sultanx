import { BadRequestException } from '@nestjs/common';
import { CrewChatService } from './crew-chat.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewChatKind } from './schemas/crew-chat-message.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { CHAT_FILTER_DEFAULTS } from '../config/keys/chat-filter.schema';

describe('CrewChatService', () => {
  const repo = {
    insert: jest.fn(),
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

    it('stores and delivers an emoji sticker (id 0-11) without the wheel', async () => {
      const ack = await service.send('me', { sticker: '11', clientId: 'c-3' });

      expect(repo.insert).toHaveBeenCalledWith({
        crewId: 'crew-1',
        userId: 'me',
        kind: CrewChatKind.STICKER,
        text: null,
        sticker: '11',
        masked: false,
      });
      expect(sockets.emitToUser).toHaveBeenCalledWith(
        'friend',
        'crew:chat:message',
        expect.objectContaining({ kind: CrewChatKind.STICKER, sticker: '11' }),
      );
      expect(ack).toMatchObject({ ok: true, clientId: 'c-3' });
    });

    it.each([
      ['NOT_IN_CREW', null, { text: 'hi' }],
      ['EMPTY', undefined, { text: '   ' }],
      ['EMPTY', undefined, { text: 'hi', sticker: 'STK-001' }],
      ['TOO_LONG', undefined, { text: 'a'.repeat(201) }],
      ['STICKER_NOT_EQUIPPED', undefined, { sticker: 'STK-001' }],
    ])('rejects %s', async (code, membership, dto) => {
      if (membership === null) crewMembers.findByUserId.mockResolvedValue(null);

      const ack = await service.send('me', dto);

      expect(ack).toMatchObject({ ok: false, code });
      expect(repo.insert).not.toHaveBeenCalled();
      expect(sockets.emitToUser).not.toHaveBeenCalled();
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

    it('rejects a player with no crew', async () => {
      crewMembers.findCrewIdByUserId.mockResolvedValue(null);

      await expect(service.history('me')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('account deletion', () => {
    it('deletes the player chat text (OI-019, Legal Rule 3)', async () => {
      await service.purgeUser('me');

      expect(repo.deleteByUserId).toHaveBeenCalledWith('me');
    });
  });
});
