import { PlayerReportService } from './player-report.service';
import {
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
  ReportTarget,
} from './schemas/player-report.schema';

/** BF34a #10/#11: chat evidence, earlier removals, ADM-17b report block. */
const ME = '507f1f77bcf86cd799439011';
const THEM = '507f1f77bcf86cd799439012';
const CASE = '507f1f77bcf86cd7994390cc';
const CREW = '507f1f77bcf86cd7994390ee';
const NOW = new Date('2026-11-30T10:00:00Z');

describe('PlayerReportService · BF34a', () => {
  const repo = {
    openCase: jest.fn(),
    addReport: jest.fn(),
    findCase: jest.fn(),
    reportsOfCase: jest.fn(),
    countNameRemoved: jest.fn(),
    casesAgainst: jest.fn(),
  };
  const users = {
    findUserByPlayerId: jest.fn(),
    getProfilesByMongoUserId: jest.fn(),
  };
  const crews = { crewIdOf: jest.fn(), findCardsByIds: jest.fn() };
  const evidence = { capture: jest.fn(), ofCase: jest.fn() };
  let svc: PlayerReportService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new PlayerReportService(
      repo as never,
      users as never,
      { now: () => NOW } as never,
      crews as never,
      evidence as never,
    );
    users.findUserByPlayerId.mockResolvedValue({ _id: THEM });
    repo.openCase.mockResolvedValue({ _id: CASE });
    repo.addReport.mockResolvedValue(true);
    crews.crewIdOf.mockResolvedValue(CREW);
    crews.findCardsByIds.mockResolvedValue([]);
    evidence.capture.mockResolvedValue(3);
    users.getProfilesByMongoUserId.mockResolvedValue(
      new Map([
        [THEM, { id: '4829105736', first_name: 'ZainDrift' }],
        [ME, { id: '1111111111', first_name: 'Me' }],
      ]),
    );
  });

  describe('#11 chat evidence at report time', () => {
    it('a counted Chat report snapshots the shared crew chat', async () => {
      await svc.submit(
        ME,
        '4829105736',
        ReportReason.HARASSMENT,
        ReportSurface.CHAT,
      );
      expect(evidence.capture).toHaveBeenCalledWith({
        caseId: CASE,
        reporterId: ME,
        reportedId: THEM,
        crewId: CREW,
        now: NOW,
      });
    });

    it('no snapshot for other surfaces, repeat reports or different crews', async () => {
      await svc.submit(
        ME,
        '4829105736',
        ReportReason.HARASSMENT,
        ReportSurface.PROFILE,
      );
      repo.addReport.mockResolvedValueOnce(false);
      await svc.submit(
        ME,
        '4829105736',
        ReportReason.HARASSMENT,
        ReportSurface.CHAT,
      );
      crews.crewIdOf.mockImplementation(async (id: string) =>
        id === ME ? CREW : null,
      );
      await svc.submit(
        ME,
        '4829105736',
        ReportReason.HARASSMENT,
        ReportSurface.CHAT,
      );
      expect(evidence.capture).not.toHaveBeenCalled();
    });

    it('a failed crew lookup never fails the report', async () => {
      crews.crewIdOf.mockRejectedValue(new Error('down'));
      const res = await svc.submit(
        ME,
        '4829105736',
        ReportReason.HARASSMENT,
        ReportSurface.CHAT,
      );
      expect(res.data).toEqual({ case_id: CASE, counted: true });
    });
  });

  describe('#11 ADM-18b case read', () => {
    const kase = {
      _id: CASE,
      reportedId: THEM,
      reason: ReportReason.HARASSMENT,
      status: ReportCaseStatus.OPEN,
      firstReportedAt: NOW,
      lastReportedAt: NOW,
      reviewedBy: null,
      reviewedAt: null,
      note: null,
    };

    it('returns the evidence with the reporter ref and the earlier removals', async () => {
      repo.findCase.mockResolvedValue(kase);
      repo.reportsOfCase.mockResolvedValue([
        { reporterId: ME, surface: ReportSurface.CHAT, createdAt: NOW },
      ]);
      repo.countNameRemoved.mockResolvedValue(2);
      evidence.ofCase.mockResolvedValue([
        {
          reporter_id: ME,
          captured_at: NOW.toISOString(),
          messages: [
            { at: NOW.toISOString(), text: '***', original: 'bad word' },
          ],
        },
      ]);
      const { data } = await svc.getCase(CASE);
      expect(repo.countNameRemoved).toHaveBeenCalledWith(THEM, CASE);
      expect(data.earlier_removals).toBe(2);
      expect(data.chat_evidence).toEqual([
        {
          reporter: { player_id: '1111111111', username: 'Me' },
          captured_at: NOW.toISOString(),
          messages: [
            { at: NOW.toISOString(), text: '***', original: 'bad word' },
          ],
        },
      ]);
    });

    it('a crew case has no chat evidence but still counts earlier removals', async () => {
      repo.findCase.mockResolvedValue({
        ...kase,
        reportedId: CREW,
        target: ReportTarget.CREW,
        crewId: CREW,
      });
      repo.reportsOfCase.mockResolvedValue([]);
      repo.countNameRemoved.mockResolvedValue(1);
      const { data } = await svc.getCase(CASE);
      expect(evidence.ofCase).not.toHaveBeenCalled();
      expect(data.chat_evidence).toEqual([]);
      expect(repo.countNameRemoved).toHaveBeenCalledWith(CREW, CASE);
      expect(data.earlier_removals).toBe(1);
    });
  });

  it('#10 playerSummary: open count + latest cases', async () => {
    repo.casesAgainst.mockResolvedValue({
      open: 1,
      recent: [
        {
          _id: CASE,
          reason: ReportReason.CHEATING,
          status: ReportCaseStatus.OPEN,
          reportCount: 4,
          lastReportedAt: NOW,
        },
      ],
    });
    await expect(svc.playerSummary(THEM)).resolves.toEqual({
      open_cases: 1,
      recent: [
        {
          case_id: CASE,
          reason: ReportReason.CHEATING,
          status: ReportCaseStatus.OPEN,
          reports: 4,
          latest_at: NOW.toISOString(),
        },
      ],
    });
    expect(repo.casesAgainst).toHaveBeenCalledWith(THEM, 10);
  });
});
