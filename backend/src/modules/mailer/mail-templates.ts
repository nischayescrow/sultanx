import type { MailTemplateId, MailVars, RenderedMail } from './mailer.types';

/**
 * Plain-text EN templates (Maulik §98: "Templates are plain text, in EN").
 * Keyed by template id; `{name}` placeholders are filled from the vars.
 * Staff email only: no Captain names, Player IDs or other personal data.
 */
export const MAIL_TEMPLATES: Readonly<
  Record<MailTemplateId, { subject: string; text: string }>
> = {
  ranked_activation_ready: {
    subject: 'Sultan X admin: ranked activation bar met for {mode_name}',
    text: [
      'The ranked-activation data bar is met for {mode_name}.',
      '',
      'Weeks live: {weeks_live} (bar: 4 weeks, or 50,000 matches)',
      'Completed matches: {matches}',
      'Exploit reports: {exploit_pct}% of matches (bar: under 0.5%)',
      'Match-length variation: {variation_pct}% (bar: under 25%)',
      'Measured at: {measured_at} (Asia/Riyadh)',
      '',
      'You approve the switch. Open ADM-04 Ranked activation in the admin to review the numbers and activate ranked.',
    ].join('\n'),
  },
  design_change_request: {
    subject: 'Sultan X admin: design change request {request_id}',
    text: [
      'A design change was proposed in the admin (ADM-45).',
      '',
      'GDD doc: {gdd_doc}',
      'Rule: {gdd_rule}',
      'Proposed change: {change}',
      'Reason: {reason}',
      'Proposed by: {proposer_role}',
      '',
      'Nothing changes in the game or the GDD until you decide. Open Design change requests in the admin to review it.',
    ].join('\n'),
  },
  notif_kill_switch: {
    subject: 'Sultan X admin: push kill switch {state} ({scope})',
    text: [
      'The push kill switch was changed.',
      '',
      'Scope: {scope}',
      'Sending: {state}',
      'Campaigns paused: {campaigns_paused}',
      'Changed by: {actor_role}',
      'Reason: {reason}',
      'At: {at} (Asia/Riyadh)',
      '',
      'The change is in the audit log (ADM-39).',
    ].join('\n'),
  },
  segment_request: {
    subject: 'Sultan X admin: new segment request {request_id}',
    text: [
      'A new notification segment was requested in the admin (Notifications > Segments).',
      '',
      'Name: {name}',
      'Logic: {logic}',
      'Use: {use}',
      'Reason: {reason}',
      'Requested by: {requester_role}',
      '',
      'Segment logic changes go through analytics review, not panel edits. Open Segments in the admin to see the request.',
    ].join('\n'),
  },
};

const PLACEHOLDER = /\{([a-z_]+)\}/g;
/** Header-safe: no line breaks in the subject. */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ');

/** Fills `{name}` placeholders; a missing var renders as "—". */
export function renderMail(id: MailTemplateId, vars: MailVars): RenderedMail {
  const tpl = MAIL_TEMPLATES[id];
  const fill = (s: string) =>
    s.replace(PLACEHOLDER, (_, name: string) => {
      const v = vars[name];
      return v === undefined || v === null || v === '' ? '—' : String(v);
    });
  return { subject: oneLine(fill(tpl.subject)), text: fill(tpl.text) };
}

const RIYADH = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Riyadh',
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** "30 Nov 2026, 14:05" on the server clock (Asia/Riyadh, GMS #28). */
export function riyadhTime(at: Date): string {
  return RIYADH.format(at);
}
