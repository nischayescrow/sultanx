import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Post,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { AdminAuditRepository } from '@/modules/admin-audit/repositories/admin-audit.repository';
import type { AdminAuditEntry } from '@/modules/admin-audit/types/admin-audit.types';
import { UserService } from '@/modules/user/user.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { RequestContextHook } from '@/common/request-context/request-context.hook';

/** Stands in for a config service that attaches old → new to the audit row. */
@Injectable()
class ProbeConfigService {
  value = 1;

  constructor(private readonly audit: AdminAuditService) {}

  async set(next: number, reason: string): Promise<{ value: number }> {
    const before = { value: this.value };
    this.value = next;
    await this.audit.record({
      target: 'config:probe',
      before,
      after: { value: next },
      reason,
    });
    return { value: next };
  }

  async setTwo(): Promise<void> {
    await this.audit.record({ target: 'config:a', before: 1, after: 2 });
    await this.audit.record({ target: 'config:b', before: 3, after: 4 });
  }
}

@Controller('probe')
class ProbeController {
  constructor(private readonly config: ProbeConfigService) {}

  @AdminOnly()
  @Get('seed')
  seed() {
    return { ok: true };
  }

  @AdminOnly(UserRole.DESIGN)
  @Post('config')
  setConfig(@Body() body: { value: number; reason: string }) {
    return this.config.set(body.value, body.reason);
  }

  @AdminOnly(UserRole.DESIGN)
  @Post('two')
  two() {
    return this.config.setTwo();
  }

  @AdminOnly()
  @Post('fail')
  fail() {
    throw new BadRequestException('nope');
  }

  @AdminRead(UserRole.DESIGN)
  @Get('read')
  read() {
    return { ok: true };
  }
}

const ROLES: Record<string, UserRole | null> = {
  admin: UserRole.ADMIN,
  design: UserRole.DESIGN,
  player: null,
};

describe('AdminAuditInterceptor', () => {
  let app: NestFastifyApplication;
  const rows: AdminAuditEntry[] = [];
  const repo = {
    insert: jest.fn(async (entry: AdminAuditEntry) => {
      rows.push(entry);
    }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
      providers: [
        ProbeConfigService,
        AdminAuditService,
        RequestContextHook,
        { provide: AdminAuditRepository, useValue: repo },
        {
          provide: UserService,
          useValue: {
            isAdmin: async (id: string) => ROLES[id] === UserRole.ADMIN,
            getStaffRole: async (id: string) => ROLES[id] ?? null,
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    // Stands in for AuthGuard: the caller id comes from a test header.
    app
      .getHttpAdapter()
      .getInstance()
      .addHook(
        'preHandler',
        (req: FastifyRequest, _reply: FastifyReply, done: () => void) => {
          req.user = String(req.headers['x-user'] ?? '');
          done();
        },
      );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    rows.length = 0;
    repo.insert.mockClear();
  });

  it('is applied by every @AdminOnly route', () => {
    for (const handler of [
      ProbeController.prototype.seed,
      ProbeController.prototype.setConfig,
      ProbeController.prototype.fail,
    ]) {
      const interceptors = Reflect.getMetadata(
        '__interceptors__',
        handler,
      ) as unknown[];
      expect(interceptors).toContain(AdminAuditInterceptor);
    }
  });

  it('AdminRead: same guard, no audit row (the log records changes)', async () => {
    const ok = await app.inject({
      method: 'GET',
      url: '/probe/read',
      headers: { 'x-user': 'design' },
    });
    expect(ok.statusCode).toBe(200);
    const refused = await app.inject({
      method: 'GET',
      url: '/probe/read',
      headers: { 'x-user': 'player' },
    });
    expect(refused.statusCode).toBe(403);
    expect(rows).toHaveLength(0);
  });

  it('writes exactly one row per successful admin call', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/probe/seed?dry=1',
      headers: { 'x-user': 'admin' },
    });

    expect(res.statusCode).toBe(200);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: 'admin',
      role: 'ADMIN',
      source: 'http',
      route: '/probe/seed',
      method: 'GET',
      outcome: 'ok',
      error: null,
      query: { dry: '1' },
    });
    expect(rows[0].at).toBeInstanceOf(Date);
  });

  it('captures before/after and reason from the service on the same row', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/probe/config',
      headers: { 'x-user': 'design' },
      payload: { value: 7, reason: 'tune' },
    });

    expect(res.statusCode).toBe(201);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      role: 'DESIGN',
      target: 'config:probe',
      before: { value: 1 },
      after: { value: 7 },
      reason: 'tune',
      outcome: 'ok',
    });
  });

  it('gives a second change in the same call its own row', async () => {
    await app.inject({
      method: 'POST',
      url: '/probe/two',
      headers: { 'x-user': 'admin' },
    });

    expect(rows.map((r) => r.target).sort()).toEqual(['config:a', 'config:b']);
    expect(rows.every((r) => r.route === '/probe/two')).toBe(true);
  });

  it('writes one row with the error when the handler fails', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/probe/fail',
      headers: { 'x-user': 'admin' },
    });

    expect(res.statusCode).toBe(400);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: 'error', error: 'nope' });
  });

  it('writes nothing when the guard rejects the caller', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/probe/seed',
      headers: { 'x-user': 'player' },
    });

    expect(res.statusCode).toBe(403);
    expect(rows).toHaveLength(0);
  });

  it('still answers when the audit write fails', async () => {
    repo.insert.mockRejectedValueOnce(new Error('mongo down'));
    const res = await app.inject({
      method: 'GET',
      url: '/probe/seed',
      headers: { 'x-user': 'admin' },
    });

    expect(res.statusCode).toBe(200);
  });
});
