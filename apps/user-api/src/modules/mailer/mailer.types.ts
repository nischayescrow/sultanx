/**
 * BF34b NEW-5 (Maulik §98 / §99): staff email from the game backend.
 *
 * Recipients are staff roles, never Captains. Each role's address list comes
 * from env (`MAIL_TO_*`, set per environment by Nischay); code and logs only
 * ever name the role.
 */
export const MAIL_RECIPIENT_ROLES = [
  /** Bilkesh (Lead): ranked-activation alert (Ashish Q1, reply row 2). */
  'lead',
  /** Ashish (Design): design-change requests (Ashish Q5). */
  'design',
  /** Live Ops manager: the push kill switch (Ashish Q15, reply row 24). */
  'live_ops_manager',
  /** Analytics: "Request new segment" tickets (Notifications Segments, NEW-15). */
  'analytics',
] as const;
export type MailRecipientRole = (typeof MAIL_RECIPIENT_ROLES)[number];

export const MAIL_TEMPLATE_IDS = [
  'ranked_activation_ready',
  'design_change_request',
  'notif_kill_switch',
  'segment_request',
] as const;
export type MailTemplateId = (typeof MAIL_TEMPLATE_IDS)[number];

/** Template variables: plain strings / numbers only (no Captain data). */
export type MailVars = Record<string, string | number | boolean | null>;

/** One rendered plain-text email (EN; Phase 1). */
export interface RenderedMail {
  subject: string;
  text: string;
}

/** What a transport receives. */
export interface OutgoingMail extends RenderedMail {
  to: string[];
}

/**
 * Provider-neutral transport. `log` on dev / tests (sends nothing), `smtp`
 * in staging / production (Google Workspace SMTP relay).
 */
export interface MailTransport {
  readonly kind: 'log' | 'smtp';
  send(mail: OutgoingMail): Promise<void>;
}

/** Result stored per send (no body, no address). */
export type MailSendResult =
  'sent' | 'logged' | 'rate_limited' | 'no_recipient' | 'failed';

export interface MailSendOutcome {
  result: MailSendResult;
  template: MailTemplateId;
  role: MailRecipientRole;
}
