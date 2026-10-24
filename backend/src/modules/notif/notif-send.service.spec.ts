import { Types } from 'mongoose';
import { NOTIF_DEFAULTS } from '@/modules/config/keys/notif.schema';
import { NOTIF_GUARDRAILS_DEFAULTS } from '@/modules/config/keys/notif-guardrails.schema';
import { CALENDAR_WINDOWS_DEFAULTS } from '@/modules/config/keys/calendar-windows.schema';
import { SEASON_CALENDAR_DEFAULTS } from '@/modules/config/keys/season-calendar.schema';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { localInstant } from './notif-policy';
import { NotifSendService, type SendRequest } from './notif-send.service';
import type { FcmMessage, FcmResult, FcmTransport } from './fcm/fcm.transport';
import {
  NOTIF_PUSH_EVENT,
  NotifCategory,
  SendOutcome,
  SuppressReason,
} from './types/notif.types';

const USER = new Types.ObjectId().toHexString();
const NOON = localInstant('2026-11-04', '12:00', 'Asia/Riyadh');

function setup(opts: {
  now?: Date;
  killSwitch?: typeof NOTIF_DEFAULTS;
  profile?: Record<string, unknown> | null;
  tokens?: string[];
  results?: FcmResult[];
  claim?: Types.ObjectId | null;
} = {}) {
  const sent: FcmMessage[][] = [];
  const fcm: FcmTransport = {
    live: false,
    sendEach: jest.fn((msgs: FcmMessage[]) => {
      sent.push(msgs);
      return Promise.resolve(
        opts.results ?? msgs.map(() => ({ success: true, messageId: 'm' })),
      );
    }),
  };
  const sendId = opts.claim === undefined ? new Types.ObjectId() : opts.claim;
  const tokens = {
    findByUsers: jest.fn().mockResolvedValue(
      (opts.tokens ?? ['tok-a-0000000000000000000', 'tok-b-0000000000000000000']).map((token) => ({
        userId: new Types.ObjectId(USER),
        token,
      })),
    ),
    deleteTokens: jest.fn().mockResolvedValue(1),
  };
  const profiles = {
    findByUsers: jest.fn().mockResolvedValue(
      opts.profile === null
        ? []
        : [{ userId: new Types.ObjectId(USER), tzName: 'Asia/Riyadh', pushEnabled: true, categories: { economy: true, progression: true, liveops: true, social: true, monetization: true, system: true }, ...(opts.profile ?? {}) }],
    ),
  };
  const sendLog = {
    recentByUsers: jest.fn().mockResolvedValue(new Map()),
    claim: jest.fn().mockResolvedValue(sendId),
    insertMany: jest.fn().mockResolvedValue(undefined),
    finish: jest.fn().mockResolvedValue(undefined),
    findById: jest.fn(),
  };
  const queue = {
    setHandler: jest.fn(),
    add: jest.fn().mockResolvedValue(undefined),
    deadLetterAdd: jest.fn(),
  };
  const values: Record<string, unknown> = {
    notif: opts.killSwitch ?? NOTIF_DEFAULTS,
    notif_guardrails: NOTIF_GUARDRAILS_DEFAULTS,
    calendar_windows: CALENDAR_WINDOWS_DEFAULTS,
    season_calendar: SEASON_CALENDAR_DEFAULTS,
  };
  const config = { get: jest.fn((k: string) => Promise.resolve(values[k])) };
  const clock = {
    now: () => opts.now ?? NOON,
    seasonIndex: () => 0,
    seasonBounds: () => ({ start: NOON, end: NOON }),
    startOfWeek: () => NOON,
  };
  const gameSettings = { getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH) };
  const socket = { emitToUser: jest.fn() };
  const service = new NotifSendService(
    fcm,
    tokens as never,
    profiles as never,
    sendLog as never,
    queue as never,
    config as never,
    clock as never,
    gameSettings as never,
    socket as never,
  );
  return { service, fcm, sent, tokens, sendLog, queue, socket };
}

const outbid = (over: Partial<SendRequest> = {}): SendRequest => ({
  userId: USER,
  nt: 'NT-017',
  variant: 'A',
  triggerRef: 'bid:1',
  vars: { plate_number: 'D 7', current_bid: 1200, id: 'auc1' },
  ...over,
});

describe('NotifSendService (the only path to FCM)', () => {
  it('sends to every device on the category channel and logs the claim', async () => {
    const { service, sent, sendLog, socket } = setup();
    const [r] = await service.sendMany([outbid()]);
    expect(r.outcome).toBe(SendOutcome.SENT);
    expect(sent[0]).toHaveLength(2);
    expect(sent[0][0]).toMatchObject({
      title: 'Outbid on D 7',
      body: 'Your bid was passed at 1200 RG.',
      category: NotifCategory.SOCIAL,
      data: { nt: 'NT-017', deeplink: 'sultanx://auction/auc1' },
    });
    expect(sendLog.claim).toHaveBeenCalledWith(
      expect.objectContaining({ claimKey: `${USER}:NT-017:bid:1`, outcome: SendOutcome.PENDING }),
    );
    expect(sendLog.finish).toHaveBeenCalledWith(
      expect.any(Types.ObjectId),
      expect.objectContaining({ outcome: SendOutcome.SENT, delivered: 2 }),
    );
    // Foreground card for an online Captain.
    expect(socket.emitToUser).toHaveBeenCalledWith(
      USER,
      NOTIF_PUSH_EVENT,
      expect.objectContaining({ nt: 'NT-017', title: 'Outbid on D 7' }),
    );
  });

  it('kill switch (global or category) stops the batch before FCM', async () => {
    for (const killSwitch of [
      { ...NOTIF_DEFAULTS, global_enabled: false },
      { ...NOTIF_DEFAULTS, categories: { ...NOTIF_DEFAULTS.categories, social: false } },
    ]) {
      const { service, fcm, sendLog } = setup({ killSwitch });
      const [r] = await service.sendMany([outbid()]);
      expect(r.reason).toBe(SuppressReason.KILL_SWITCH);
      expect(fcm.sendEach).not.toHaveBeenCalled();
      expect(sendLog.insertMany).toHaveBeenCalledWith([
        expect.objectContaining({ suppressReason: SuppressReason.KILL_SWITCH }),
      ]);
    }
  });

  it('a muted category (or push off) gets no push', async () => {
    for (const profile of [
      { categories: { economy: true, progression: true, liveops: true, social: false, monetization: true, system: true } },
      { pushEnabled: false },
    ]) {
      const { service, fcm } = setup({ profile });
      const [r] = await service.sendMany([outbid()]);
      expect(r.reason).toBe(SuppressReason.OPT_OUT);
      expect(fcm.sendEach).not.toHaveBeenCalled();
    }
  });

  it('System off stops System pushes only', async () => {
    const profile = { categories: { economy: true, progression: true, liveops: true, social: true, monetization: true, system: false } };
    const a = setup({ profile });
    expect((await a.service.sendMany([outbid()]))[0].outcome).toBe(SendOutcome.SENT);
    const b = setup({ profile });
    const [r] = await b.service.sendMany([
      { userId: USER, nt: 'NT-005', variant: 'A', triggerRef: 'r1', vars: { sku_name: 'Falcon Vault', term: '30 days', receipt_no: 'R1' } },
    ]);
    expect(r.reason).toBe(SuppressReason.OPT_OUT);
  });

  it('quiet hours shift the push to 09:00 local when it has not expired', async () => {
    const now = localInstant('2026-11-04', '23:30', 'Asia/Riyadh');
    const { service, fcm, queue } = setup({ now });
    const [r] = await service.sendMany([outbid()]);
    expect(r.outcome).toBe(SendOutcome.DEFERRED);
    expect(fcm.sendEach).not.toHaveBeenCalled();
    const delay = localInstant('2026-11-05', '09:00', 'Asia/Riyadh').getTime() - now.getTime();
    expect(queue.add).toHaveBeenCalledWith('send', expect.objectContaining({ nt: 'NT-017' }), { jobId: undefined, delayMs: delay });

    const expiring = setup({ now });
    const [e] = await expiring.service.sendMany([
      outbid({ expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString() }),
    ]);
    expect(e.reason).toBe(SuppressReason.EXPIRED);
  });

  it('the claim key dedupes a retried event', async () => {
    const { service, fcm } = setup({ claim: null });
    const [r] = await service.sendMany([outbid()]);
    expect(r.reason).toBe(SuppressReason.DEDUPE);
    expect(fcm.sendEach).not.toHaveBeenCalled();
  });

  it('deletes UNREGISTERED tokens and retries 5xx with back-off', async () => {
    const { service, tokens, queue, sendLog } = setup({
      results: [
        { success: false, errorCode: 'messaging/registration-token-not-registered' },
        { success: false, errorCode: 'messaging/server-unavailable' },
      ],
    });
    await service.sendMany([outbid()]);
    expect(tokens.deleteTokens).toHaveBeenCalledWith(['tok-a-0000000000000000000']);
    expect(queue.add).toHaveBeenCalledWith(
      'retry',
      expect.objectContaining({ attempt: 1, messages: [expect.objectContaining({ token: 'tok-b-0000000000000000000' })] }),
      expect.objectContaining({ delayMs: expect.any(Number) }),
    );
    expect(sendLog.finish).toHaveBeenCalledWith(
      expect.any(Types.ObjectId),
      expect.objectContaining({ outcome: SendOutcome.PENDING, releaseClaim: false }),
    );
  });

  it('deletes Installation IDs that FCM reports as not registered', async () => {
    const { service, tokens, queue } = setup({
      results: [
        { success: false, errorCode: 'messaging/installation-id-not-registered' },
        { success: true, messageId: 'm-1' },
      ],
    });
    await service.sendMany([outbid()]);
    expect(tokens.deleteTokens).toHaveBeenCalledWith(['tok-a-0000000000000000000']);
    expect(queue.add).not.toHaveBeenCalledWith('retry', expect.anything(), expect.anything());
  });

  it('keeps tokens on mismatched-credential (a wrong FCM key must not wipe every device)', async () => {
    const { service, tokens, queue } = setup({
      results: [
        { success: false, errorCode: 'messaging/mismatched-credential' },
        { success: false, errorCode: 'messaging/mismatched-credential' },
      ],
    });
    await service.sendMany([outbid()]);
    expect(tokens.deleteTokens).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalledWith('retry', expect.anything(), expect.anything());
  });

  it('dead-letters after the third attempt', async () => {
    const { service, queue, sendLog } = setup({
      results: [{ success: false, errorCode: 'messaging/internal-error' }],
    });
    const id = new Types.ObjectId();
    sendLog.findById.mockResolvedValue({ _id: id, nt: 'NT-017', category: NotifCategory.SOCIAL, errorCodes: [] });
    await service.runJob('retry', {
      sendId: String(id),
      attempt: 2,
      delivered: 0,
      messages: [{ token: 't', title: 'x', body: 'y', category: NotifCategory.SOCIAL, imageUrl: null, data: {}, collapseKey: 'k' }],
    });
    expect(queue.deadLetterAdd).toHaveBeenCalledWith(expect.objectContaining({ sendId: String(id), failed: 1 }));
    expect(sendLog.finish).toHaveBeenCalledWith(id, expect.objectContaining({ outcome: SendOutcome.FAILED, releaseClaim: true }));
  });

  it('no token → logged as no_token; unfilled copy → failed', async () => {
    const a = setup({ tokens: [] });
    expect((await a.service.sendMany([outbid()]))[0].reason).toBe(SuppressReason.NO_TOKEN);
    const b = setup();
    const [r] = await b.service.sendMany([outbid({ vars: {} })]);
    expect(r.outcome).toBe(SendOutcome.FAILED);
    expect(b.fcm.sendEach).not.toHaveBeenCalled();
  });

  it('test sends skip the guardrails but never reuse a claim key', async () => {
    const { service, sendLog } = setup({
      killSwitch: { ...NOTIF_DEFAULTS, global_enabled: false },
      now: localInstant('2026-11-04', '02:00', 'Asia/Riyadh'),
    });
    const [r] = await service.sendMany([outbid({ isTest: true })]);
    expect(r.outcome).toBe(SendOutcome.SENT);
    expect(sendLog.claim).toHaveBeenCalledWith(
      expect.objectContaining({ isTest: true, claimKey: undefined }),
    );
  });
});
