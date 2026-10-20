import { NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ClockService } from '@/modules/clock/clock.service';
import { ClientConfigService } from '@/modules/client-config/client-config.service';
import { SCORING_CONSTANTS_V1 } from '@/modules/scoring/constants.v1';
import { RemoteConfigController } from './config.controller';
import { ClientConfigViewService } from './client-config-view.service';
import { RemoteConfigService } from './config.service';
import { AbService } from './ab.service';
import { CAR_GRAB_DEFAULTS } from './keys/club.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

describe('GET /config/client', () => {
  let app: NestFastifyApplication;
  let config: RemoteConfigService;
  const clientConfig = {
    findByVersion: jest.fn(async (build: number) => {
      if (build !== 42) throw new NotFoundException();
      return {
        data: {
          clientBuildVersion: 42,
          updateRequired: false,
          underMaintenance: {
            currentStatus: false,
            upcomingStatus: true,
            message: 'Maintenance at 02:00',
          },
        },
      };
    }),
  };

  beforeAll(async () => {
    const redis = fakeRedis();
    config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: async () => undefined } as never,
      new ClockService(),
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [RemoteConfigController],
      providers: [
        ClientConfigViewService,
        { provide: RemoteConfigService, useValue: config },
        { provide: ClientConfigService, useValue: clientConfig },
        { provide: AbService, useValue: {} },
        ClockService,
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await config.onModuleInit();
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves scoring, flags, build status and the fetch interval with an ETag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config/client?build=42&lang=ar',
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers.etag).toMatch(/^W\/".+"$/);
    const body = res.json<{
      data: Record<string, unknown> & { modes: unknown[] };
    }>();
    expect(body.data).toMatchObject({
      fetch_interval_s: 300,
      versions: {
        scoring: 1,
        flags: 1,
        lobby: 1,
        club_car_grab: 1,
        prosperity: 1,
      },
      client: {
        build: 42,
        update_required: false,
        under_maintenance: false,
        upcoming_maintenance: true,
        message: 'Maintenance at 02:00',
      },
      club: { room_size: 8, challenge_s: 60, roam_s: 120 },
      car_grab: CAR_GRAB_DEFAULTS,
      prosperity: { index: 1, next: null },
      flags: {},
      scoring: SCORING_CONSTANTS_V1,
    });
    expect(body.data.modes).toContainEqual({
      code: 'drift_duel',
      state: 'available',
      auto: true,
      custom: true,
      solo: false,
      ranked: true,
      message: null,
    });
    expect(body.data.modes).toContainEqual(
      expect.objectContaining({ code: 'royal_chase', state: 'locked' }),
    );
    expect(clientConfig.findByVersion).toHaveBeenCalledWith(42, '', 'ar');
  });

  it('answers 304 with no body when If-None-Match matches', async () => {
    const first = await app.inject({
      method: 'GET',
      url: '/config/client?build=42',
    });
    const etag = first.headers.etag as string;

    const second = await app.inject({
      method: 'GET',
      url: '/config/client?build=42',
      headers: { 'if-none-match': etag },
    });
    expect(second.statusCode).toBe(304);
    expect(second.body).toBe('');
  });

  it('changes the ETag after a config activation', async () => {
    const first = await app.inject({ method: 'GET', url: '/config/client' });
    await config.createDraft('flags', { garage_v2: true });
    await config.activate('flags', 2);

    const second = await app.inject({
      method: 'GET',
      url: '/config/client',
      headers: { 'if-none-match': first.headers.etag as string },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json<{ data: { flags: unknown } }>().data.flags).toEqual({
      garage_v2: true,
    });
  });

  it('returns client null for an unknown build', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config/client?build=7',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: { client: unknown } }>().data.client).toBeNull();
  });

  it('rejects unknown query fields', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config/client?foo=1',
    });
    expect(res.statusCode).toBe(400);
  });
});
