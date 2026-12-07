/**
 * The part of nodemailer the BF34b mailer uses (SMTP transport only). Kept
 * local instead of `@types/nodemailer`, whose v7 types pull in the AWS SES SDK.
 */
declare module 'nodemailer' {
  export interface SmtpOptions {
    host: string;
    port: number;
    /** true = TLS from the first byte (465); false = STARTTLS on 587. */
    secure: boolean;
    requireTLS?: boolean;
    auth?: { user: string; pass: string };
    connectionTimeout?: number;
    greetingTimeout?: number;
    socketTimeout?: number;
  }

  export interface SendMailOptions {
    from: string;
    to: string[];
    subject: string;
    text: string;
  }

  export interface SentMessageInfo {
    messageId?: string;
    accepted?: unknown[];
    rejected?: unknown[];
  }

  export interface Transporter {
    sendMail(options: SendMailOptions): Promise<SentMessageInfo>;
    close(): void;
  }

  export function createTransport(options: SmtpOptions): Transporter;
}
