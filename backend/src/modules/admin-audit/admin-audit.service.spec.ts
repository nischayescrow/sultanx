import mongoose from 'mongoose';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { requestContext } from '@/common/request-context/request-context';
import { AdminAuditModule } from './admin-audit.module';
import { AdminAuditService } from './admin-audit.service';
import { AdminAuditSchema } from './schemas/admin-audit.schema';
import type { AdminAuditEntry } from './types/admin-audit.types';
import { AdminAuditOutcome } from './types/admin-audit.types';

describe('AdminAuditService', () => {
  const rows: AdminAuditEntry[] = [];
  const repo = {
    insert: jest.fn(async (entry: AdminAuditEntry) => {
      rows.push(entry);
    }),
  };
  const service = new AdminAuditService(repo as never);

  beforeEach(() => {
    rows.length = 0;
    repo.insert.mockClear();
  });

  it('writes a SYSTEM row for a change made outside any admin call', async () => {
    await service.record({
      target: 'config:lobby',
      before: { a: 1 },
      after: { a: 2 },
      reason: 'cron',
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: null,
      role: 'SYSTEM',
      source: 'service',
      target: 'config:lobby',
      before: { a: 1 },
      after: { a: 2 },
      reason: 'cron',
      outcome: 'ok',
    });
  });

  it('merges the first change into the draft and writes once on commit', async () => {
    const draft = service.newDraft({
      actorId: '507f1f77bcf86cd799439011',
      role: 'DESIGN',
      route: '/admin/config/:key',
      method: 'POST',
      params: { key: 'rewards' },
      query: null,
      ip: '127.0.0.1',
    });

    await requestContext.run({ adminAudit: draft }, async () => {
      await service.record({ target: 'config:rewards', before: 1, after: 2 });
    });
    expect(rows).toHaveLength(0);

    await service.commitDraft(draft, AdminAuditOutcome.OK);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      role: 'DESIGN',
      target: 'config:rewards',
      before: 1,
      after: 2,
      outcome: 'ok',
    });
  });

  it('stores a trimmed error message on a failed call', async () => {
    const draft = service.newDraft({
      actorId: null,
      role: 'ADMIN',
      route: '/x',
      method: 'GET',
      params: null,
      query: null,
      ip: null,
    });
    await service.commitDraft(
      draft,
      AdminAuditOutcome.ERROR,
      new Error('x'.repeat(900)),
    );
    expect(rows[0].error).toHaveLength(500);
  });
});

describe('admin_audit_log storage', () => {
  it('has no TTL index and no expiring path', () => {
    for (const [, options] of AdminAuditSchema.indexes()) {
      expect(options?.expireAfterSeconds).toBeUndefined();
      expect((options as { expires?: unknown })?.expires).toBeUndefined();
    }
    AdminAuditSchema.eachPath((_path, type) => {
      expect((type.options as { expires?: unknown }).expires).toBeUndefined();
    });
  });

  it('rejects updates and deletes', async () => {
    const schema = AdminAuditSchema.clone();
    schema.set('bufferCommands', false);
    const Model = mongoose.model('AdminAuditAppendOnlyProbe', schema);

    await expect(Model.updateOne({}, { reason: 'x' }).exec()).rejects.toThrow(
      'append-only',
    );
    await expect(Model.deleteMany({}).exec()).rejects.toThrow('append-only');
    await expect(Model.findOneAndDelete({}).exec()).rejects.toThrow(
      'append-only',
    );
  });

  it('exposes no HTTP route (no delete route)', () => {
    const controllers = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      AdminAuditModule,
    ) as unknown[] | undefined;
    expect(controllers ?? []).toHaveLength(0);
  });
});
