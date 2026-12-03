import { HttpException } from '@nestjs/common';
import { PlayerReportService } from './player-report.service';
import {
  CREW_REPORT_CHOICES,
  CrewReportReason,
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
  ReportTarget,
} from './schemas/player-report.schema';

/** Friend System R26–R29 / ADM-18 on the report queue (M10). */
const ME = '507f1f77bcf86cd799439011';
const THEM = '507f1f77bcf86cd799439012';
const CASE = '507f1f77bcf86cd7994390cc';
const CREW = '507f1f77bcf86cd7994390ee';
const NOW = new Date('2026-10-26T10:00:00Z');

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => undefined,
    (e: unknown) =>
      e instanceof HttpException
        ? (e.getResponse() as { code?: string }).code
        : 'not-http',
  );

describe('PlayerReportService', () => {
  const repo = {
    openCase: jest.fn(),
    addReport: jest.fn(),
    findCase: jest.fn(),
    reportsOfCase: jest.fn(),
    dismiss: jest.fn(),
    listCases: jest.fn(),
    countOpenCases: jest.fn(),
    countNameRemoved: jest.fn(),
    casesAgainst: jest.fn(),
  };
  const users = {
    findUserByPlayerId: jest.fn(),
    getProfilesByMongoUserId: jest.fn(),
  };
  const clock = { now: () => NOW };
  const crews = {
    findRecord: jest.fn(),
    crewIdOf: jest.fn(),
    findCardsByIds: jest.fn(),
  };
  const evidence = { capture: jest.fn(), ofCase: jest.fn() };
  let svc: PlayerReportService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new PlayerReportService(
      repo as never,
      users as never,
      clock as never,
      crews as never,
      evidence as never,
    );
    repo.countNameRemoved.mockResolvedValue(0);
    evidence.ofCase.mockResolvedValue([]);
    evidence.capture.mockResolvedValue(0);
    crews.findRecord.mockResolvedValue({ _id: CREW });
    crews.crewIdOf.mockResolvedValue(null);
    crews.findCardsByIds.mockResolvedValue([
      { id: CREW, crewCode: 'CR-48213', name: 'Bad Name', tag: 'BADN' },
    ]);
    users.findUserByPlayerId.mockResolvedValue({ _id: THEM });
    repo.openCase.mockResolvedValue({ _id: CASE });
    repo.addReport.mockResolvedValue(true);
    users.getProfilesByMongoUserId.mockResolvedValue(
      new Map([
        [THEM, { id: '4829105736', first_name: 'ZainDrift' }],
        [ME, { id: '1111111111', first_name: 'Me' }],
      ]),
    );
  });

  it('files the report on the open case for that player and reason', async () => {
    const res = await svc.submit(
      ME,
      '4829105736',
      ReportReason.HARASSMENT,
      ReportSurface.FRIEND_LIST,
    );
    expect(res.data).toEqual({ case_id: CASE, counted: true });
    expect(repo.openCase).toHaveBeenCalledWith(
      THEM,
      ReportReason.HARASSMENT,
      NOW,
    );
    expect(repo.addReport).toHaveBeenCalledWith(
      expect.objectContaining({
        caseId: CASE,
        reporterId: ME,
        reportedId: THEM,
        surface: ReportSurface.FRIEND_LIST,
      }),
    );
  });

  it('QA-FR B5: match_id is kept only on a Cheating report from a match surface', async () => {
    const MATCH = '507f1f77bcf86cd7994390dd';
    const cases: [ReportReason, ReportSurface, string | null][] = [
      [ReportReason.CHEATING, ReportSurface.POST_MATCH, MATCH],
      [ReportReason.HARASSMENT, ReportSurface.POST_MATCH, null],
      [ReportReason.OFFENSIVE_PROFILE, ReportSurface.POST_MATCH, null],
      [ReportReason.CHEATING, ReportSurface.FRIEND_LIST, null],
    ];
    for (const [reason, surface, kept] of cases) {
      repo.addReport.mockClear();
      await svc.submit(ME, '4829105736', reason, surface, MATCH);
      expect(repo.addReport).toHaveBeenCalledWith(
        expect.objectContaining({ reason, matchId: kept }),
      );
    }
  });

  it('a repeat report is accepted but not counted twice', async () => {
    repo.addReport.mockResolvedValue(false);
    const res = await svc.submit(
      ME,
      '4829105736',
      ReportReason.CHEATING,
      ReportSurface.RECENT,
    );
    expect(res.data.counted).toBe(false);
  });

  it('refuses yourself and unknown players', async () => {
    users.findUserByPlayerId.mockResolvedValueOnce({ _id: ME });
    expect(
      await codeOf(
        svc.submit(
          ME,
          '1111111111',
          ReportReason.CHEATING,
          ReportSurface.SEARCH,
        ),
      ),
    ).toBe('REPORT_SELF');
    users.findUserByPlayerId.mockResolvedValueOnce(null);
    expect(
      await codeOf(
        svc.submit(
          ME,
          '9999999999',
          ReportReason.CHEATING,
          ReportSurface.SEARCH,
        ),
      ),
    ).toBe('PLAYER_NOT_FOUND');
  });

  it('ADM-18b case lists every reporter with the surface', async () => {
    repo.findCase.mockResolvedValue({
      _id: CASE,
      reportedId: THEM,
      reason: ReportReason.HARASSMENT,
      status: ReportCaseStatus.OPEN,
      firstReportedAt: NOW,
      lastReportedAt: NOW,
      reviewedBy: null,
      reviewedAt: null,
      note: null,
    });
    repo.reportsOfCase.mockResolvedValue([
      { reporterId: ME, surface: ReportSurface.POST_MATCH, createdAt: NOW },
    ]);
    const { data } = await svc.getCase(CASE);
    expect(data.reported).toEqual({
      player_id: '4829105736',
      username: 'ZainDrift',
    });
    expect(data.reports).toEqual([
      {
        reporter: { player_id: '1111111111', username: 'Me' },
        surface: ReportSurface.POST_MATCH,
        created_at: NOW.toISOString(),
      },
    ]);
  });

  it('dismiss closes an open case once; a closed case says so', async () => {
    repo.dismiss.mockResolvedValueOnce(null);
    repo.findCase.mockResolvedValueOnce({ _id: CASE });
    expect(await codeOf(svc.dismiss(CASE, ME, 'ok'))).toBe('CASE_NOT_OPEN');
    repo.dismiss.mockResolvedValueOnce(null);
    repo.findCase.mockResolvedValueOnce(null);
    expect(await codeOf(svc.dismiss(CASE, ME, undefined))).toBe(
      'CASE_NOT_FOUND',
    );
  });

  it('row 33: Dismiss on a Captain case is filed under player:<Player ID>; a crew case is not', async () => {
    const audit = { record: jest.fn() };
    const audited = new PlayerReportService(
      repo as never,
      users as never,
      clock as never,
      crews as never,
      evidence as never,
      audit as never,
    );
    repo.dismiss.mockResolvedValue({ _id: CASE });
    const read = jest.spyOn(audited, 'getCase');
    read.mockResolvedValueOnce({
      data: { reported: { player_id: '4829105736', username: 'ZainDrift' } },
    } as never);
    await audited.dismiss(CASE, ME, 'ok');
    expect(audit.record).toHaveBeenCalledWith({
      target: 'player:4829105736',
    });

    audit.record.mockClear();
    read.mockResolvedValueOnce({
      data: { reported: { player_id: null, username: null } },
    } as never);
    await audited.dismiss(CASE, ME, 'ok');
    expect(audit.record).not.toHaveBeenCalled();
  });

  describe('M21 round 2 · Report a Crew (Crew System R18, SOC-14c)', () => {
    const crewCase = {
      _id: CASE,
      reportedId: CREW,
      target: ReportTarget.CREW,
      crewId: CREW,
      reason: CrewReportReason.OFFENSIVE_CREW_NAME,
      status: ReportCaseStatus.OPEN,
      reportCount: 1,
      surfaces: [ReportSurface.CREW],
      firstReportedAt: NOW,
      lastReportedAt: NOW,
      reviewedBy: null,
      reviewedAt: null,
      note: null,
    };

    it('files a crew report on the open case for that crew and reason', async () => {
      const res = await svc.submitCrew(
        ME,
        CREW,
        CrewReportReason.OFFENSIVE_CREW_NAME,
      );
      expect(res.data).toEqual({ case_id: CASE, counted: true });
      expect(repo.openCase).toHaveBeenCalledWith(
        CREW,
        CrewReportReason.OFFENSIVE_CREW_NAME,
        NOW,
        ReportTarget.CREW,
      );
      expect(repo.addReport).toHaveBeenCalledWith(
        expect.objectContaining({
          caseId: CASE,
          reporterId: ME,
          reportedId: CREW,
          crewId: CREW,
          surface: ReportSurface.CREW,
        }),
      );
    });

    it('takes the SOC-14c Harassment and Cheating rows as crew cases too', async () => {
      await svc.submitCrew(ME, CREW, ReportReason.CHEATING);
      expect(repo.openCase).toHaveBeenCalledWith(
        CREW,
        ReportReason.CHEATING,
        NOW,
        ReportTarget.CREW,
      );
      expect(CREW_REPORT_CHOICES).toEqual([
        'harassment',
        'offensive_crew_name',
        'impersonation',
        'spam_advertising',
        'cheating',
      ]);
    });

    it('refuses an unknown crew and your own crew', async () => {
      crews.findRecord.mockResolvedValueOnce(null);
      expect(
        await codeOf(svc.submitCrew(ME, CREW, CrewReportReason.IMPERSONATION)),
      ).toBe('CREW_NOT_FOUND');
      crews.crewIdOf.mockResolvedValueOnce(CREW);
      expect(
        await codeOf(svc.submitCrew(ME, CREW, CrewReportReason.IMPERSONATION)),
      ).toBe('REPORT_OWN_CREW');
      expect(repo.openCase).not.toHaveBeenCalled();
    });

    it('the queue shows the crew on a crew case and the Captain on the rest', async () => {
      repo.listCases.mockResolvedValue({
        rows: [
          crewCase,
          {
            ...crewCase,
            _id: 'case-2',
            reportedId: THEM,
            target: undefined,
            crewId: undefined,
          },
        ],
        total: 2,
      });
      repo.countOpenCases.mockResolvedValue(2);
      const { data } = await svc.listCases({ page: 1, limit: 50 });
      expect(data[0]).toEqual(
        expect.objectContaining({
          target: ReportTarget.CREW,
          reported: { player_id: null, username: null },
          crew: { crew_id: 'CR-48213', name: 'Bad Name', tag: 'BADN' },
        }),
      );
      expect(data[1]).toEqual(
        expect.objectContaining({
          target: ReportTarget.PLAYER,
          reported: { player_id: '4829105736', username: 'ZainDrift' },
          crew: null,
        }),
      );
      expect(crews.findCardsByIds).toHaveBeenCalledWith([CREW]);
      expect(users.getProfilesByMongoUserId).toHaveBeenCalledWith([THEM]);
    });

    it('a disbanded crew shows empty crew fields', async () => {
      repo.findCase.mockResolvedValue(crewCase);
      repo.reportsOfCase.mockResolvedValue([]);
      crews.findCardsByIds.mockResolvedValueOnce([]);
      const { data } = await svc.getCase(CASE);
      expect(data.target).toBe(ReportTarget.CREW);
      expect(data.crew).toEqual({ crew_id: null, name: null, tag: null });
    });

    it('Captain actions refuse a crew case; crew actions refuse a Captain case', async () => {
      repo.findCase.mockResolvedValue(crewCase);
      expect(await codeOf(svc.openCase(CASE))).toBe('CASE_IS_CREW');
      await expect(svc.openCrewCase(CASE)).resolves.toEqual({
        crewId: CREW,
        reason: CrewReportReason.OFFENSIVE_CREW_NAME,
      });
      repo.findCase.mockResolvedValue({
        ...crewCase,
        reportedId: THEM,
        target: undefined,
      });
      expect(await codeOf(svc.openCrewCase(CASE))).toBe('CASE_NOT_CREW');
      repo.findCase.mockResolvedValue({
        ...crewCase,
        status: ReportCaseStatus.DISMISSED,
      });
      expect(await codeOf(svc.openCrewCase(CASE))).toBe('CASE_NOT_OPEN');
    });
  });
});
