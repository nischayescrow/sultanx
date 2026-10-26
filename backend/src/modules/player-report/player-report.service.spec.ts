import { HttpException } from '@nestjs/common';
import { PlayerReportService } from './player-report.service';
import {
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
} from './schemas/player-report.schema';

/** Friend System R26–R29 / ADM-18 on the report queue (M10). */
const ME = '507f1f77bcf86cd799439011';
const THEM = '507f1f77bcf86cd799439012';
const CASE = '507f1f77bcf86cd7994390cc';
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
  };
  const users = {
    findUserByPlayerId: jest.fn(),
    getProfilesByMongoUserId: jest.fn(),
  };
  const clock = { now: () => NOW };
  let svc: PlayerReportService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new PlayerReportService(repo as never, users as never, clock as never);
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
    expect(repo.openCase).toHaveBeenCalledWith(THEM, ReportReason.HARASSMENT, NOW);
    expect(repo.addReport).toHaveBeenCalledWith(
      expect.objectContaining({
        caseId: CASE,
        reporterId: ME,
        reportedId: THEM,
        surface: ReportSurface.FRIEND_LIST,
      }),
    );
  });

  it('a repeat report is accepted but not counted twice', async () => {
    repo.addReport.mockResolvedValue(false);
    const res = await svc.submit(ME, '4829105736', ReportReason.CHEATING, ReportSurface.RECENT);
    expect(res.data.counted).toBe(false);
  });

  it('refuses yourself and unknown players', async () => {
    users.findUserByPlayerId.mockResolvedValueOnce({ _id: ME });
    expect(
      await codeOf(svc.submit(ME, '1111111111', ReportReason.CHEATING, ReportSurface.SEARCH)),
    ).toBe('REPORT_SELF');
    users.findUserByPlayerId.mockResolvedValueOnce(null);
    expect(
      await codeOf(svc.submit(ME, '9999999999', ReportReason.CHEATING, ReportSurface.SEARCH)),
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
    expect(data.reported).toEqual({ player_id: '4829105736', username: 'ZainDrift' });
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
    expect(await codeOf(svc.dismiss(CASE, ME, undefined))).toBe('CASE_NOT_FOUND');
  });
});
