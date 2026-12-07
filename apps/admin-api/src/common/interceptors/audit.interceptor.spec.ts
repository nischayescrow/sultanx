import { AsyncResource } from 'node:async_hooks';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, defer, throwError } from 'rxjs';
import { ACCESS_KEY, type AccessRule } from '@/common/access/access.decorators';
import { AuditService } from '@/modules/audit/audit.service';
import type { AuditRepository } from '@/modules/audit/repositories/audit.repository';
import type { AuditEntry } from '@/modules/audit/types/audit.types';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { AuditInterceptor } from './audit.interceptor';

type Req = Record<string, unknown>;

const setup = (rule?: AccessRule) => {
  const rows: AuditEntry[] = [];
  const repo = {
    insert: jest.fn((entry: AuditEntry) => {
      rows.push(entry);
      return Promise.resolve();
    }),
  } as unknown as AuditRepository;
  const audit = new AuditService(repo);
  const reflector = new Reflector();
  jest
    .spyOn(reflector, 'getAllAndOverride')
    .mockImplementation((key) => (key === ACCESS_KEY ? rule : undefined));
  const interceptor = new AuditInterceptor(reflector, audit);
  const context = (req: Req) =>
    ({
      getType: () => 'http',
      getHandler: () => () => undefined,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => req }),
    }) as unknown as ExecutionContext;
  return { rows, audit, interceptor, context };
};

const request = (over: Req = {}): Req => ({
  method: 'PATCH',
  originalUrl: '/admin/store/update/abc',
  baseUrl: '',
  route: { path: '/admin/store/update/:id' },
  params: { id: 'abc' },
  query: {},
  headers: {},
  body: { rcPrice: 100 },
  user: '65f000000000000000000001',
  staffRole: UserRole.LIVE_OPS,
  ip: '127.0.0.1',
  ...over,
});

/** Like Nest's InterceptorsConsumer: the handler keeps the async context of `handle()`. */
const handler = (fn: () => unknown): CallHandler => ({
  handle: () => defer(AsyncResource.bind(async () => fn())),
});

describe('AuditInterceptor', () => {
  it('writes one row per write with the body as `after`', async () => {
    const { rows, interceptor, context } = setup({
      kind: 'area',
      area: 'store',
    });
    await firstValueFrom(
      interceptor.intercept(
        context(request()),
        handler(() => 'ok'),
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      role: 'LIVE_OPS',
      route: '/admin/store/update/:id',
      method: 'PATCH',
      target: 'admin/store:abc',
      after: { rcPrice: 100 },
      outcome: 'ok',
    });
  });

  it('skips reads and public routes', async () => {
    const { rows, interceptor, context } = setup({ kind: 'public' });
    await firstValueFrom(
      interceptor.intercept(
        context(request()),
        handler(() => 'ok'),
      ),
    );
    const read = setup({ kind: 'area', area: 'store' });
    await firstValueFrom(
      read.interceptor.intercept(
        read.context(request({ method: 'GET' })),
        handler(() => 'ok'),
      ),
    );
    expect(rows).toHaveLength(0);
    expect(read.rows).toHaveLength(0);
  });

  it('takes the reason from the header and redacts secrets', async () => {
    const { rows, interceptor, context } = setup();
    const req = request({
      headers: { 'x-audit-reason': encodeURIComponent('Eid tuning') },
      body: { password: 'x', nested: { token: 'y', keep: 1 } },
    });
    await firstValueFrom(
      interceptor.intercept(
        context(req),
        handler(() => 1),
      ),
    );
    expect(rows[0].reason).toBe('Eid tuning');
    expect(rows[0].after).toEqual({
      password: '[redacted]',
      nested: { token: '[redacted]', keep: 1 },
    });
  });

  it('keeps old → new values a service attached', async () => {
    const { rows, audit, interceptor, context } = setup();
    await firstValueFrom(
      interceptor.intercept(
        context(request()),
        handler(async () => {
          await audit.record({
            target: 'config:lobby',
            before: { v: 1 },
            after: { v: 2 },
          });
          return 'ok';
        }),
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      target: 'config:lobby',
      before: { v: 1 },
      after: { v: 2 },
    });
  });

  it('records failed calls and rethrows', async () => {
    const { rows, interceptor, context } = setup();
    const failing: CallHandler = {
      handle: () => throwError(() => new Error('boom')),
    };
    await expect(
      firstValueFrom(interceptor.intercept(context(request()), failing)),
    ).rejects.toThrow('boom');
    expect(rows[0]).toMatchObject({ outcome: 'error', error: 'boom' });
  });
});
