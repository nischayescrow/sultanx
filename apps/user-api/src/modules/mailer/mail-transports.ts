import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import type { SmtpSettings } from './mailer.config';
import type { MailTransport, OutgoingMail } from './mailer.types';

/**
 * Dev / tests: sends nothing. Logs only that a mail would go out (recipient
 * count and subject length), never the addresses or the body.
 */
export class LogMailTransport implements MailTransport {
  readonly kind = 'log' as const;
  private readonly logger = new Logger('MailLog');
  readonly sent: OutgoingMail[] = [];

  constructor(private readonly keep = false) {}

  async send(mail: OutgoingMail): Promise<void> {
    if (this.keep) this.sent.push(mail);
    this.logger.log(`mail (log transport, not sent) to=${mail.to.length}`);
    return Promise.resolve();
  }
}

/**
 * Staging / production: SMTP (Google Workspace SMTP relay, Maulik §98).
 * STARTTLS is required on 587; 465 uses TLS from the start.
 */
export class SmtpMailTransport implements MailTransport {
  readonly kind = 'smtp' as const;
  private readonly transporter: Transporter;

  constructor(
    settings: SmtpSettings,
    private readonly from: string,
    factory: typeof createTransport = createTransport,
  ) {
    this.transporter = factory({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      requireTLS: !settings.secure,
      ...(settings.auth ? { auth: settings.auth } : {}),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(mail: OutgoingMail): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
    });
  }
}
