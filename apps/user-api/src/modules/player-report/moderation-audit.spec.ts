import { requestContext } from '@/common/request-context/request-context';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { AdminAuditOutcome } from '@/modules/admin-audit/types/admin-audit.types';
import { auditPlayerDecision, playerAuditTarget } from './moderation-audit';

/** Row 33 (Ashish FINAL) "Other decisions": moderation rows filed under the Captain. */
describe('Row 33 · player audit target', () => {
  it('is `player:<Player ID>`', () => {
    expect(playerAuditTarget('4829105736')).toBe('player:4829105736');
  });

  it('does nothing without a Player ID or an audit service', async () => {
    const audit = { record: jest.fn() };
    await auditPlayerDecision(audit as never, null);
    await auditPlayerDecision(audit as never, undefined);
    await auditPlayerDecision(undefined, '4829105736');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('sets the target on the call row and keeps its other fields', async () => {
    const repo = { insert: jest.fn().mockResolvedValue(undefined) };
    const service = new AdminAuditService(repo as never);
    const draft = service.newDraft({
      actorId: 'staff-1',
      role: 'SUPPORT',
      route: '/support/admin/report-cases/:caseId/suspend',
      method: 'POST',
      params: { caseId: 'c1' },
      query: null,
      ip: '10.0.0.1',
      reason: 'spam in chat',
    });

    await requestContext.run({ adminAudit: draft }, () =>
      auditPlayerDecision(service, '4829105736'),
    );
    await service.commitDraft(draft, AdminAuditOutcome.OK);

    expect(repo.insert).toHaveBeenCalledTimes(1);
    expect(repo.insert.mock.calls[0][0]).toMatchObject({
      target: 'player:4829105736',
      actorId: 'staff-1',
      role: 'SUPPORT',
      route: '/support/admin/report-cases/:caseId/suspend',
      params: { caseId: 'c1' },
      reason: 'spam in chat',
      before: null,
      after: null,
      outcome: AdminAuditOutcome.OK,
    });
  });
});
