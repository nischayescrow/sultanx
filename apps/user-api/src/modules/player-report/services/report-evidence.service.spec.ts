import { Types } from 'mongoose';
import { ReportEvidenceService } from './report-evidence.service';
import { CrewChatKind } from '../../crew-chat/schemas/crew-chat-message.schema';
import { REPORT_EVIDENCE_MAX_MESSAGES } from '../schemas/report-chat-evidence.schema';

/** BF34a #11 · Chat System #18 report evidence. */
const CASE = '507f1f77bcf86cd7994390cc';
const ME = '507f1f77bcf86cd799439011';
const THEM = '507f1f77bcf86cd799439012';
const CREW = '507f1f77bcf86cd7994390ee';
const NOW = new Date('2026-11-30T10:00:00Z');

/** A mongoose query stub: chain methods return itself, exec() resolves. */
function query<T>(result: T) {
  const q = {
    sort: jest.fn(() => q),
    limit: jest.fn(() => q),
    lean: jest.fn(() => q),
    exec: jest.fn(async () => result),
  };
  return q;
}

describe('ReportEvidenceService', () => {
  const m1 = new Types.ObjectId();
  const m2 = new Types.ObjectId();
  let evidence: { updateOne: jest.Mock; find: jest.Mock };
  let messages: { find: jest.Mock };
  let originals: { find: jest.Mock };
  let msgQuery: ReturnType<typeof query>;
  let svc: ReportEvidenceService;

  beforeEach(() => {
    msgQuery = query([
      { _id: m1, text: 'h*** you', createdAt: NOW },
      { _id: m2, text: 'gg', createdAt: new Date(NOW.getTime() - 60_000) },
    ]);
    evidence = { updateOne: jest.fn(async () => ({})), find: jest.fn() };
    messages = { find: jest.fn(() => msgQuery) };
    originals = {
      find: jest.fn(() => query([{ messageId: m1, text: 'hate you' }])),
    };
    svc = new ReportEvidenceService(
      evidence as never,
      messages as never,
      originals as never,
    );
  });

  it("copies the reported Captain's latest text messages with originals", async () => {
    const kept = await svc.capture({
      caseId: CASE,
      reporterId: ME,
      reportedId: THEM,
      crewId: CREW,
      now: NOW,
    });
    expect(kept).toBe(2);
    const [filter] = messages.find.mock.calls[0];
    expect(String(filter.crewId)).toBe(CREW);
    expect(String(filter.userId)).toBe(THEM);
    expect(filter.kind).toBe(CrewChatKind.TEXT);
    expect(filter.createdAt.$gte).toEqual(
      new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000),
    );
    expect(msgQuery.limit).toHaveBeenCalledWith(REPORT_EVIDENCE_MAX_MESSAGES);

    const [where, update, opts] = evidence.updateOne.mock.calls[0];
    expect(String(where.caseId)).toBe(CASE);
    expect(String(where.reporterId)).toBe(ME);
    expect(opts).toEqual({ upsert: true });
    expect(update.$setOnInsert.messages).toEqual([
      { messageId: m1, at: NOW, text: 'h*** you', original: 'hate you' },
      {
        messageId: m2,
        at: new Date(NOW.getTime() - 60_000),
        text: 'gg',
        original: null,
      },
    ]);
  });

  it('stores nothing when there is no message', async () => {
    messages.find.mockReturnValue(query([]));
    await expect(
      svc.capture({
        caseId: CASE,
        reporterId: ME,
        reportedId: THEM,
        crewId: CREW,
        now: NOW,
      }),
    ).resolves.toBe(0);
    expect(evidence.updateOne).not.toHaveBeenCalled();
  });

  it('never throws: a database error keeps nothing', async () => {
    evidence.updateOne.mockRejectedValue(new Error('down'));
    await expect(
      svc.capture({
        caseId: CASE,
        reporterId: ME,
        reportedId: THEM,
        crewId: CREW,
        now: NOW,
      }),
    ).resolves.toBe(0);
  });

  it('reads a case newest first as ISO strings', async () => {
    evidence.find.mockReturnValue(
      query([
        {
          reporterId: new Types.ObjectId(ME),
          createdAt: NOW,
          messages: [{ at: NOW, text: '***', original: null }],
        },
      ]),
    );
    await expect(svc.ofCase(CASE)).resolves.toEqual([
      {
        reporter_id: ME,
        captured_at: NOW.toISOString(),
        messages: [{ at: NOW.toISOString(), text: '***', original: null }],
      },
    ]);
    await expect(svc.ofCase('nope')).resolves.toEqual([]);
  });
});
