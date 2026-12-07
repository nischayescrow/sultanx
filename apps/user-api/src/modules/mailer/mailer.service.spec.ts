import { validate } from '@/config/env/env.validation';
import { renderMail, riyadhTime } from './mail-templates';
import { LogMailTransport, SmtpMailTransport } from './mail-transports';
import { readMailerConfig, type MailerConfig } from './mailer.config';
import { MailerService } from './mailer.service';
import type { MailTransport, OutgoingMail } from './mailer.types';

const RECIPIENTS = {
  lead: ['lead@example.test'],
  design: ['design@example.test'],
  live_ops_manager: [],
  analytics: [],
};
const config = (over: Partial<MailerConfig> = {}): MailerConfig => ({
  transport: 'log',
  smtp: null,
  from: null,
  recipients: RECIPIENTS,
  perHour: 2,
  ...over,
});

function fakeRedis() {
  const counts = new Map<string, number>();
  return {
    incr: jest.fn(async (k: string) => {
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return counts.get(k)!;
    }),
    expire: jest.fn(async () => 1),
  };
}

function setup(
  transport: MailTransport = new LogMailTransport(true),
  cfg = config(),
) {
  const rows: Record<string, unknown>[] = [];
  const log = {
    create: jest.fn(async (r: Record<string, unknown>) => rows.push(r)),
  };
  const redis = fakeRedis();
  const service = new MailerService(
    cfg,
    transport,
    log as never,
    redis as never,
  );
  return { service, rows, transport, redis };
}

const VARS = {
  request_id: 'DCR-0001',
  gdd_doc: 'Rank Algorithm',
  gdd_rule: 'Formulas #22',
  change: 'Carry 70 %',
  reason: 'Retention',
  proposer_role: 'LIVE_OPS',
};

describe('BF34b NEW-5 mailer', () => {
  it('renders plain-text EN templates; missing vars show "—"; subject is one line', () => {
    const mail = renderMail('design_change_request', {
      ...VARS,
      request_id: 'A\nB',
      reason: null,
    });
    expect(mail.subject).toBe('Sultan X admin: design change request A B');
    expect(mail.text).toContain('Rule: Formulas #22');
    expect(mail.text).toContain('Reason: —');
    expect(mail.text).not.toMatch(/\{[a-z_]+\}/);
    expect(riyadhTime(new Date('2026-11-30T09:05:00Z'))).toBe(
      '30 Nov 2026, 12:05',
    );
  });

  it('sends to the role list and logs role, template and result only', async () => {
    const { service, rows, transport } = setup();
    await expect(
      service.send({
        template: 'design_change_request',
        role: 'design',
        vars: VARS,
        ref: 'design_change:1',
      }),
    ).resolves.toEqual({
      result: 'logged',
      template: 'design_change_request',
      role: 'design',
    });
    expect((transport as LogMailTransport).sent[0].to).toEqual([
      'design@example.test',
    ]);
    expect(rows).toEqual([
      expect.objectContaining({
        template: 'design_change_request',
        recipientRole: 'design',
        result: 'logged',
        transport: 'log',
        errorCode: null,
        ref: 'design_change:1',
      }),
    ]);
    // No body, subject or address is stored.
    expect(JSON.stringify(rows)).not.toMatch(
      /example\.test|Carry 70|Retention/,
    );
  });

  it('no address for the role → no_recipient (nothing sent)', async () => {
    const { service, transport } = setup();
    const out = await service.send({
      template: 'notif_kill_switch',
      role: 'live_ops_manager',
      vars: {},
    });
    expect(out.result).toBe('no_recipient');
    expect((transport as LogMailTransport).sent).toHaveLength(0);
  });

  it('rate-limits per template and role per hour', async () => {
    const { service } = setup();
    const at = new Date('2027-02-01T10:00:00Z');
    const send = () =>
      service.send({
        template: 'ranked_activation_ready',
        role: 'lead',
        vars: {},
        at,
      });
    expect((await send()).result).toBe('logged');
    expect((await send()).result).toBe('logged');
    expect((await send()).result).toBe('rate_limited');
    // The next hour opens again.
    const later = await service.send({
      template: 'ranked_activation_ready',
      role: 'lead',
      vars: {},
      at: new Date('2027-02-01T11:00:00Z'),
    });
    expect(later.result).toBe('logged');
  });

  it('a transport error is "failed" with the code only, and never throws', async () => {
    const err = Object.assign(new Error('535 auth failed for user x'), {
      code: 'EAUTH',
    });
    const smtp: MailTransport = {
      kind: 'smtp',
      send: jest.fn(async () => {
        throw err;
      }),
    };
    const { service, rows } = setup(smtp);
    const out = await service.send({
      template: 'design_change_request',
      role: 'design',
      vars: VARS,
    });
    expect(out.result).toBe('failed');
    expect(rows[0]).toMatchObject({
      result: 'failed',
      errorCode: 'EAUTH',
      transport: 'smtp',
    });
    expect(JSON.stringify(rows)).not.toContain('auth failed');
  });

  it('SMTP transport passes host / STARTTLS / auth to nodemailer and sends plain text', async () => {
    const sendMail = jest.fn(async () => ({}));
    const factory = jest.fn(() => ({ sendMail, close: jest.fn() }));
    const t = new SmtpMailTransport(
      { host: 'smtp-relay.example.test', port: 587, secure: false, auth: null },
      'noreply@example.test',
      factory as never,
    );
    const mail: OutgoingMail = {
      to: ['a@example.test'],
      subject: 's',
      text: 't',
    };
    await t.send(mail);
    expect(factory).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp-relay.example.test',
        port: 587,
        secure: false,
        requireTLS: true,
      }),
    );
    expect(factory.mock.calls[0]).not.toEqual([
      expect.objectContaining({ auth: expect.anything() }),
    ]);
    expect(sendMail).toHaveBeenCalledWith({
      from: 'noreply@example.test',
      ...mail,
    });
  });

  it('config: log by default and always on development / test; smtp only when fully set', () => {
    const smtpEnv = {
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: 'smtp-relay.example.test',
      MAIL_FROM: 'noreply@example.test',
      SMTP_USER: 'u',
      SMTP_PASS: 'p',
      MAIL_TO_LEAD: ' a@example.test , b@example.test ',
    };
    expect(readMailerConfig({}).transport).toBe('log');
    expect(
      readMailerConfig({ ...smtpEnv, NODE_ENV: 'development' }).transport,
    ).toBe('log');
    expect(readMailerConfig({ ...smtpEnv, NODE_ENV: 'test' }).transport).toBe(
      'log',
    );
    expect(readMailerConfig({ ...smtpEnv, SMTP_HOST: '' }).transport).toBe(
      'log',
    );
    const prod = readMailerConfig(smtpEnv);
    expect(prod).toMatchObject({
      transport: 'smtp',
      smtp: {
        host: 'smtp-relay.example.test',
        port: 587,
        secure: false,
        auth: { user: 'u', pass: 'p' },
      },
      perHour: 20,
    });
    expect(prod.recipients.lead).toEqual(['a@example.test', 'b@example.test']);
    expect(prod.recipients.design).toEqual([]);
  });

  it('env validation: smtp is refused on development / test and needs host + sender; login both or neither', () => {
    const base = {
      PORT: '1',
      MONGODB_URI: 'x',
      REDIS_HOST: 'x',
      REDIS_PORT: '1',
      REDIS_USERNAME: 'x',
      REDIS_PASSWORD: 'x',
      CACHE_TTL: '1',
      GOOGLE_CLIENT_ID: 'x',
      GOOGLE_CLIENT_SECRET: 'x',
      ACCESS_TOKEN_SECRET: 'x',
      ACCESS_TOKEN_EXPIRES_IN: '1h',
      REFRESH_TOKEN_SECRET: 'x',
      REFRESH_TOKEN_EXPIRES_IN: '1d',
      FIREBASE_PROJECT_ID: 'x',
      FIREBASE_CLIENT_EMAIL: 'x',
      FIREBASE_PRIVATE_KEY: 'x',
      APPLE_CLIENT_ID: 'x',
      LEVEL_BASE_XP: '1',
      LEVEL_MUTIPLIER: '1',
      DEFAULT_LANGUAGE: 'en',
      THROTTLE_SHORT_TTL_MS: '1',
      THROTTLE_SHORT_LIMIT: '1',
      THROTTLE_TTL_MS: '1',
      THROTTLE_LIMIT: '1',
    };
    expect(() => validate(base)).not.toThrow();
    expect(() =>
      validate({
        ...base,
        MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'h',
        MAIL_FROM: 'f',
        NODE_ENV: 'development',
      }),
    ).toThrow(/MAIL_TRANSPORT/);
    expect(() => validate({ ...base, MAIL_TRANSPORT: 'smtp' })).toThrow(
      /SMTP_HOST/,
    );
    expect(() =>
      validate({
        ...base,
        MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'h',
        MAIL_FROM: 'f',
      }),
    ).not.toThrow();
    expect(() => validate({ ...base, SMTP_USER: 'u' })).toThrow(/SMTP_PASS/);
    // The error text names fields, never values.
    try {
      validate({
        ...base,
        SMTP_USER: 'u',
        SMTP_PASS: '',
        MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: 'secret-host',
      });
    } catch (e) {
      expect(String(e)).not.toContain('secret-host');
    }
  });
});
