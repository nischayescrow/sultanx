import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import { MatchStatus } from '@/modules/match-history/schemas/match-history.schema';
import { RoomType } from '../schemas/match-players-data.schema';
import { SearchCustomRoomQueryDto } from './search-custom-room.dto';

/** Matches global ValidationPipe options in main.ts */
const validationPipe = new ValidationPipe({
  stopAtFirstError: true,
  forbidNonWhitelisted: true,
  transform: true,
  whitelist: true,
});

async function transformQueryDto<T>(
  metatype: new (...args: unknown[]) => T,
  payload: unknown,
): Promise<T> {
  return validationPipe.transform(payload, {
    type: 'query',
    metatype,
  }) as Promise<T>;
}

const validQueryPayload = {
  text: 'room-abc',
  gameMode: new Types.ObjectId().toHexString(),
  status: String(MatchStatus.CREATED),
  roomType: String(RoomType.CREATED_ROOM),
  isPrivateRoom: 'true',
  finished: 'false',
  startDate: '2026-07-01',
  endDate: '2026-07-31',
  page: '0',
  limit: '20',
};

describe('SearchCustomRoomQueryDto', () => {
  it('accepts a valid full query payload', async () => {
    const result = await transformQueryDto(
      SearchCustomRoomQueryDto,
      validQueryPayload,
    );

    expect(result).toEqual(
      expect.objectContaining({
        text: 'room-abc',
        gameMode: validQueryPayload.gameMode,
        status: MatchStatus.CREATED,
        roomType: RoomType.CREATED_ROOM,
        isPrivateRoom: true,
        finished: false,
        startDate: '2026-07-01',
        endDate: '2026-07-31',
        page: 0,
        limit: 20,
      }),
    );
  });

  it('accepts an empty query (all filters optional)', async () => {
    const result = await transformQueryDto(SearchCustomRoomQueryDto, {});

    expect(result).toEqual(
      expect.objectContaining({
        page: 0,
        limit: 20,
      }),
    );
    expect(result.text).toBeUndefined();
    expect(result.gameMode).toBeUndefined();
    expect(result.status).toBeUndefined();
  });

  it('accepts a single filter', async () => {
    const result = await transformQueryDto(SearchCustomRoomQueryDto, {
      text: 'solo-filter',
    });

    expect(result.text).toBe('solo-filter');
  });

  it('accepts multiple filters without optional dates', async () => {
    const result = await transformQueryDto(SearchCustomRoomQueryDto, {
      roomType: String(RoomType.ONLINE_ROOM),
      finished: 'true',
      page: '1',
      limit: '10',
    });

    expect(result).toEqual(
      expect.objectContaining({
        roomType: RoomType.ONLINE_ROOM,
        finished: true,
        page: 1,
        limit: 10,
      }),
    );
  });

  describe('validation', () => {
    it('rejects empty text string', async () => {
      await expect(
        transformQueryDto(SearchCustomRoomQueryDto, { text: '' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid MongoId gameMode', async () => {
      await expect(
        transformQueryDto(SearchCustomRoomQueryDto, {
          gameMode: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid status enum', async () => {
      await expect(
        transformQueryDto(SearchCustomRoomQueryDto, { status: '99' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid roomType enum', async () => {
      await expect(
        transformQueryDto(SearchCustomRoomQueryDto, { roomType: '99' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum status string key that is invalid', async () => {
      await expect(
        transformQueryDto(SearchCustomRoomQueryDto, {
          status: 'NOT_A_STATUS',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects unknown / extra query properties', async () => {
      await expect(
        transformQueryDto(SearchCustomRoomQueryDto, {
          text: 'ok',
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum acceptance', () => {
    it('accepts valid MatchStatus values', async () => {
      const created = await transformQueryDto(SearchCustomRoomQueryDto, {
        status: String(MatchStatus.CREATED),
      });
      const completed = await transformQueryDto(SearchCustomRoomQueryDto, {
        status: String(MatchStatus.COMPLETED),
      });

      expect(created.status).toBe(MatchStatus.CREATED);
      expect(completed.status).toBe(MatchStatus.COMPLETED);
    });

    it('accepts valid RoomType values', async () => {
      for (const roomType of [
        RoomType.ONLINE_ROOM,
        RoomType.CREATED_ROOM,
        RoomType.JOINED_ROOM,
        RoomType.TRAINING,
      ]) {
        const result = await transformQueryDto(SearchCustomRoomQueryDto, {
          roomType: String(roomType),
        });
        expect(result.roomType).toBe(roomType);
      }
    });
  });
});
