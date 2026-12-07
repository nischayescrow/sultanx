/**
 * Play sessions against the development Mongo (P1 T12): the service on the
 * real repository, the 30-minute idle boundary and the one-open-session
 * index. Uses random user ids and deletes its rows afterwards. No Redis.
 */
import mongoose, { Connection, Model, Types } from 'mongoose';
import { ClockService } from '../src/modules/clock/clock.service';
import {
  PlaySession,
  PlaySessionDocument,
  PlaySessionSchema,
} from '../src/modules/play-session/schemas/play-session.schema';
import { PlaySessionRepository } from '../src/modules/play-session/repositories/play-session.repository';
import { PlaySessionService } from '../src/modules/play-session/play-session.service';
import { PlaySessionOpenReason } from '../src/modules/play-session/types/play-session.types';

const T0 = new Date('2026-10-19T10:00:00.000Z');
const MIN = 60_000;

describe('Play sessions on Mongo (e2e)', () => {
  let conn: Connection;
  let model: Model<PlaySessionDocument>;
  let service: PlaySessionService;
  const now = { value: T0 };
  const users: Types.ObjectId[] = [];
  const newUser = () => {
    const id = new Types.ObjectId();
    users.push(id);
    return id.toString();
  };

  beforeAll(async () => {
    conn = await mongoose
      .createConnection(process.env.MONGODB_URI!)
      .asPromise();
    model = conn.model<PlaySessionDocument>(
      PlaySession.name,
      PlaySessionSchema,
    );
    await model.createIndexes();
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockImplementation(() => now.value);
    service = new PlaySessionService(new PlaySessionRepository(model), clock);
  });

  afterAll(async () => {
    await model.deleteMany({ userId: { $in: users } });
    await conn.close();
  });

  beforeEach(() => {
    now.value = T0;
  });

  it('cold start → new; resume at 29:59 → same; 30:00 after the last activity → new', async () => {
    const user = newUser();
    const a = await service.open(user, PlaySessionOpenReason.COLD_START);
    const b = await service.open(user, PlaySessionOpenReason.COLD_START);
    expect(b.play_session_id).not.toBe(a.play_session_id);

    now.value = new Date(T0.getTime() + 30 * MIN - 1000);
    const c = await service.open(user, PlaySessionOpenReason.RESUME);
    expect(c.play_session_id).toBe(b.play_session_id);

    now.value = new Date(now.value.getTime() + 30 * MIN);
    const d = await service.open(user, PlaySessionOpenReason.RESUME);
    expect(d.play_session_id).not.toBe(c.play_session_id);

    const rows = await model.find({ userId: new Types.ObjectId(user) }).lean();
    expect(rows.filter((r) => r.open)).toHaveLength(1);
    expect(rows.find((r) => r._id === c.play_session_id)).toMatchObject({
      open: false,
      closeReason: 'idle',
    });
  });

  it('parallel cold starts end with one open session', async () => {
    const user = newUser();
    await Promise.all(
      Array.from({ length: 5 }, () =>
        service.open(user, PlaySessionOpenReason.COLD_START),
      ),
    );
    await expect(
      model.countDocuments({ userId: new Types.ObjectId(user), open: true }),
    ).resolves.toBe(1);
  });
});
