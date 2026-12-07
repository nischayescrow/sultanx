import { MAIL_RECIPIENT_ROLES, type MailRecipientRole } from './mailer.types';

type Env = Record<string, string | undefined>;

export interface SmtpSettings {
  host: string;
  port: number;
  /** true = implicit TLS (465); false = STARTTLS required (587). */
  secure: boolean;
  /** Both or neither: the Workspace relay may allow by IP instead of login. */
  auth: { user: string; pass: string } | null;
}

export interface MailerConfig {
  transport: 'log' | 'smtp';
  smtp: SmtpSettings | null;
  from: string | null;
  recipients: Record<MailRecipientRole, string[]>;
  /** Sends per template and recipient role per hour (then `rate_limited`). */
  perHour: number;
}

export const MAILER_CONFIG = Symbol('MAILER_CONFIG');
export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

/** Env var holding each role's address list (comma-separated). */
export const MAIL_TO_ENV: Readonly<Record<MailRecipientRole, string>> = {
  lead: 'MAIL_TO_LEAD',
  design: 'MAIL_TO_DESIGN',
  live_ops_manager: 'MAIL_TO_LIVE_OPS_MANAGER',
  analytics: 'MAIL_TO_ANALYTICS',
};

const DEFAULT_PER_HOUR = 20;

/** Boxes where a real send is never allowed (Maulik §98: log-only on dev / tests). */
export function isNoSendEnv(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'development' || nodeEnv === 'test';
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * BF34b NEW-5: reads the mailer env. Fails closed to `log` when SMTP is not
 * fully set or the box is dev / test (env validation also refuses that at
 * start). Never log what this returns: it holds the SMTP password.
 */
export function readMailerConfig(env: Env = process.env): MailerConfig {
  const recipients = Object.fromEntries(
    MAIL_RECIPIENT_ROLES.map((role) => [role, list(env[MAIL_TO_ENV[role]])]),
  ) as Record<MailRecipientRole, string[]>;
  const perHour = Number(env.MAIL_RATE_PER_HOUR);
  const base = {
    from: env.MAIL_FROM?.trim() || null,
    recipients,
    perHour:
      Number.isInteger(perHour) && perHour > 0 ? perHour : DEFAULT_PER_HOUR,
  };
  const host = env.SMTP_HOST?.trim();
  if (
    env.MAIL_TRANSPORT !== 'smtp' ||
    isNoSendEnv(env.NODE_ENV) ||
    !host ||
    !base.from
  ) {
    return { ...base, transport: 'log', smtp: null };
  }
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS;
  const port = Number(env.SMTP_PORT ?? 587);
  return {
    ...base,
    transport: 'smtp',
    smtp: {
      host,
      port: Number.isInteger(port) && port > 0 ? port : 587,
      secure: env.SMTP_SECURE === 'true',
      auth: user && pass ? { user, pass } : null,
    },
  };
}
