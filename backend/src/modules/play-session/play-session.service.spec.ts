import { Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ValidationPipe } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { ULID_PATTERN, ulid, ulidTime } from '@/common/ids/ulid';
import { PlaySessionService } from './play-session.service';
import {
  PlaySessionRepository,
  type PlaySessionRow,
} from './repositories/play-session.repository';
import { OpenPlaySessionDto } from './dto/open-play-session.dto';
import {
  PlaySessionCloseReason,
  PlaySessionOpenReason,
} from './types/play-session.types';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const USER = new Types.ObjectId().toString();
const T0 = new Date('2026-10-19T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;

/** In-memory repository with the same filters as the Mongo one. */
function fakeRepo() {
  const rows: PlaySessionRow[] = [];
  return {
    rows,
    findOpen: async (userId: string) => {
      await tick();
      return rows.find((r) => String(r.userId) === userId && r.open) ?? null;
    },
    findById: async (id: string) => {
      await tick();
      return rows.find((r) => r._id === id) ?? null;
    },
    insertOpen: async (input: {
      id: string;
      userId: string;
      reason: PlaySessionOpenReason;
      at: Date;
    }) => {
      await tick();
      if (rows.some((r) => String(r.userId) === input.userId && r.open)) {
        return false;
      }
      rows.push({
        _id: input.id,
        userId: new Types.ObjectId(input.userId),
        open: true,
        openReason: input.reason,
        startedAt: input.at,
        lastSeenAt: input.at,
        closedAt: null,
        closeReason: null,
      });
      return true;
    },
    touchIfActive: async (id: string, activeSince: Date, now: Date) => {
      await tick();
      const row = rows.find(
        (r) => r._id === id && r.open && r.lastSeenAt > activeSince,
      );
      if (!row) return false;
      if (now > row.lastSeenAt) row.lastSeenAt = now;
      return true;
    },
    close: async (id: string, reason: PlaySessionCloseReason, when: Date) => {
      await tick();
      const row = rows.find((r) => r._id === id && r.open);
      if (row)
        Object.assign(row, {
          open: false,
          closedAt: when,
          closeReason: reason,
        });
    },
  };
}

function setup() {
  const repo = fakeRepo();
  const clock = new ClockService();
  const now = { value: T0 };
  jest.spyOn(clock, 'now').mockImplementation(() => now.value);
  const service = new PlaySessionService(repo as never, clock);
  return { service, repo, now };
}

describe('PlaySessionService', () => {
  it('cold start always opens a new session and ends the previous one', async () => {
    const { service, repo, now } = setup();
    const first = await service.open(USER, PlaySessionOpenReason.COLD_START);
    now.value = at(1 * MIN);
    const second = await service.open(USER, PlaySessionOpenReason.COLD_START);

    expect(second.play_session_id).not.toBe(first.play_session_id);
    expect(second.resumed).toBe(false);
    expect(repo.rows[0]).toMatchObject({
      open: false,
      closeReason: PlaySessionCloseReason.COLD_START,
      closedAt: at(1 * MIN),
    });
    expect(repo.rows.filter((r) => r.open)).toHaveLength(1);
  });

  it('resume at 29:59 keeps the same session', async () => {
    const { service, now } = setup();
    const first = await service.open(USER, PlaySessionOpenReason.COLD_START);
    now.value = at(30 * MIN - 1000);
    const resumed = await service.open(USER, PlaySessionOpenReason.RESUME);

    expect(resumed).toMatchObject({
      play_session_id: first.play_session_id,
      resumed: true,
      started_at: T0.getTime(),
      server_time: at(30 * MIN - 1000).getTime(),
      idle_timeout_s: 1800,
    });
  });

  it('resume at 30:00 opens a new session; the old one closes as idle at 30:00', async () => {
    const { service, repo, now } = setup();
    const first = await service.open(USER, PlaySessionOpenReason.COLD_START);
    now.value = at(30 * MIN);
    const next = await service.open(USER, PlaySessionOpenReason.RESUME);

    expect(next.play_session_id).not.toBe(first.play_session_id);
    expect(next.resumed).toBe(false);
    expect(repo.rows[0]).toMatchObject({
      open: false,
      closeReason: PlaySessionCloseReason.IDLE,
      closedAt: at(30 * MIN),
    });
  });

  it('measures idle time from the last activity, not the start', async () => {
    const { service, now } = setup();
    const first = await service.open(USER, PlaySessionOpenReason.COLD_START);
    now.value = at(25 * MIN);
    await expect(service.touch(USER, first.play_session_id)).resolves.toBe(
      true,
    );
    now.value = at(54 * MIN);
    const resumed = await service.open(USER, PlaySessionOpenReason.RESUME);
    expect(resumed.play_session_id).toBe(first.play_session_id);
  });

  it('opens a session on resume when none exists', async () => {
    const { service } = setup();
    const view = await service.open(USER, PlaySessionOpenReason.RESUME);
    expect(view.resumed).toBe(false);
  });

  it('uses server time only: ids are ULIDs stamped with the server clock', async () => {
    const { service } = setup();
    const view = await service.open(USER, PlaySessionOpenReason.COLD_START);
    expect(view.play_session_id).toMatch(ULID_PATTERN);
    expect(ulidTime(view.play_session_id)).toBe(T0.getTime());
    expect(view.started_at).toBe(T0.getTime());
  });

  it('touch refuses another player’s session and closes an idle one', async () => {
    const { service, repo, now } = setup();
    const view = await service.open(USER, PlaySessionOpenReason.COLD_START);
    const other = new Types.ObjectId().toString();
    await expect(service.touch(other, view.play_session_id)).resolves.toBe(
      false,
    );

    now.value = at(31 * MIN);
    await expect(service.touch(USER, view.play_session_id)).resolves.toBe(
      false,
    );
    expect(repo.rows[0]).toMatchObject({ open: false, closeReason: 'idle' });
    await expect(service.currentId(USER)).resolves.toBeNull();
  });

  describe('forTicket (QA Wave 1: 409 PLAY_SESSION_INVALID on Duels)', () => {
    it('an active session is touched and kept', async () => {
      const { service, now } = setup();
      const view = await service.open(USER, PlaySessionOpenReason.COLD_START);
      now.value = at(29 * MIN);
      await expect(
        service.forTicket(USER, view.play_session_id),
      ).resolves.toEqual({ id: view.play_session_id, renewed: false });
      // the ticket was activity: 29 min later the same session still counts
      now.value = at(58 * MIN);
      await expect(
        service.forTicket(USER, view.play_session_id),
      ).resolves.toEqual({ id: view.play_session_id, renewed: false });
    });

    it('the Captain’s own idle session: the ticket opens a new one (no 409); the old closes as idle', async () => {
      const { service, repo, now } = setup();
      const view = await service.open(USER, PlaySessionOpenReason.COLD_START);
      // one long Training ticket, then the Store and a test drive: 50 min, no ticket
      now.value = at(50 * MIN);
      const r = await service.forTicket(USER, view.play_session_id);
      expect(r?.renewed).toBe(true);
      expect(r?.id).not.toBe(view.play_session_id);
      expect(repo.rows[0]).toMatchObject({
        open: false,
        closeReason: PlaySessionCloseReason.IDLE,
        closedAt: at(30 * MIN),
      });
      expect(repo.rows.filter((x) => x.open)).toHaveLength(1);
      // the next ticket with the stale id joins the same new session (one streak)
      now.value = at(53 * MIN);
      await expect(
        service.forTicket(USER, view.play_session_id),
      ).resolves.toEqual({ id: r!.id, renewed: true });
      expect(repo.rows.filter((x) => x.open)).toHaveLength(1);
    });

    it('a replaced session (newer cold start): the ticket counts in the open one', async () => {
      const { service, now } = setup();
      const old = await service.open(USER, PlaySessionOpenReason.COLD_START);
      now.value = at(2 * MIN);
      const fresh = await service.open(USER, PlaySessionOpenReason.COLD_START);
      now.value = at(3 * MIN);
      await expect(
        service.forTicket(USER, old.play_session_id),
      ).resolves.toEqual({ id: fresh.play_session_id, renewed: true });
    });

    it('an unknown id or another player’s session → null (409)', async () => {
      const { service, repo } = setup();
      const view = await service.open(USER, PlaySessionOpenReason.COLD_START);
      const other = new Types.ObjectId().toString();
      await expect(
        service.forTicket(other, view.play_session_id),
      ).resolves.toBeNull();
      await expect(service.forTicket(USER, ulid(T0))).resolves.toBeNull();
      expect(repo.rows).toHaveLength(1);
    });
  });

  it('parallel cold starts leave one open session that both callers get', async () => {
    const { service, repo } = setup();
    const [a, b] = await Promise.all([
      service.open(USER, PlaySessionOpenReason.COLD_START),
      service.open(USER, PlaySessionOpenReason.COLD_START),
    ]);
    expect(repo.rows.filter((r) => r.open)).toHaveLength(1);
    expect(a.play_session_id).toBe(b.play_session_id);
  });
});

describe('ULID', () => {
  it('is 26 Crockford chars, time-sortable and unique', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => ulid(at(i)));
    expect(ids.every((id) => ULID_PATTERN.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(1000);
    expect([...ids].sort()).toEqual(ids);
    expect(ulidTime(ids[999])).toBe(at(999).getTime());
  });
});

describe('OpenPlaySessionDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const meta = { type: 'body' as const, metatype: OpenPlaySessionDto };

  it('accepts cold_start and resume only', async () => {
    for (const reason of ['cold_start', 'resume']) {
      const dto = plainToInstance(OpenPlaySessionDto, { reason });
      expect(await validate(dto)).toHaveLength(0);
    }
    await expect(pipe.transform({ reason: 'login' }, meta)).rejects.toThrow();
  });

  it('refuses a device timestamp', async () => {
    await expect(
      pipe.transform({ reason: 'resume', client_time: 1792249200000 }, meta),
    ).rejects.toThrow();
  });
});

describe('PlaySessionRepository.deleteByUserId (account purge)', () => {
  it('deletes every session of the player by its ObjectId', async () => {
    const model = {
      deleteMany: jest.fn().mockResolvedValue({ deletedCount: 3 }),
    };
    const repo = new PlaySessionRepository(model as never);

    await expect(repo.deleteByUserId(USER)).resolves.toEqual({
      deletedCount: 3,
    });
    expect(model.deleteMany).toHaveBeenCalledWith({
      userId: new Types.ObjectId(USER),
    });
  });
});
