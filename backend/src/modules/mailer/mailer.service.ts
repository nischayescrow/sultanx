import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type Redis from 'ioredis';
import { Model } from 'mongoose';
import { REDIS_CLIENT } from '@/modules/redis/redis.constant';
import { renderMail } from './mail-templates';
import {
  MAIL_TRANSPORT,
  MAILER_CONFIG,
  type MailerConfig,
} from './mailer.config';
import type {
  MailRecipientRole,
  MailSendOutcome,
  MailSendResult,
  MailTemplateId,
  MailTransport,
  MailVars,
} from './mailer.types';
import { MailSendLog } from './schemas/mail-send-log.schema';

const HOUR_MS = 60 * 60 * 1000;

/** Error code only: SMTP messages can echo server replies, never log them. */
function errorCode(err: unknown): string {
  const code = (err as { code?: unknown })?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code)
    ? code
    : 'SEND_FAILED';
}

/**
 * BF34b NEW-5 (Maulik §98 / §99): one provider-neutral mailer for staff
 * email. Used by the ranked-activation alert (NEW-2), design-change requests
 * (NEW-6) and the push kill switch (Ashish Q15).
 *
 * - Recipients are a staff role; addresses come from env per environment.
 * - Rate-limited per template and role per hour (Redis counter).
 * - Every attempt is logged (role, template, result, transport) with no body.
 * - Never throws: email is a side effect of an action that already happened.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);

  constructor(
    @Inject(MAILER_CONFIG) private readonly config: MailerConfig,
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
    @InjectModel(MailSendLog.name) private readonly log: Model<MailSendLog>,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
  ) {}

  get transportKind(): 'log' | 'smtp' {
    return this.transport.kind;
  }

  async send(input: {
    template: MailTemplateId;
    role: MailRecipientRole;
    vars: MailVars;
    /** What the mail is about, e.g. `design_change:<id>`. */
    ref?: string | null;
    at?: Date;
  }): Promise<MailSendOutcome> {
    const at = input.at ?? new Date();
    const to = this.config.recipients[input.role] ?? [];
    let result: MailSendResult;
    let code: string | null = null;
    if (to.length === 0) {
      result = 'no_recipient';
    } else if (!(await this.withinRate(input.template, input.role, at))) {
      result = 'rate_limited';
    } else {
      try {
        await this.transport.send({
          to,
          ...renderMail(input.template, input.vars),
        });
        result = this.transport.kind === 'smtp' ? 'sent' : 'logged';
      } catch (err) {
        result = 'failed';
        code = errorCode(err);
      }
    }
    await this.record(input.template, input.role, result, code, input.ref, at);
    return { result, template: input.template, role: input.role };
  }

  private async withinRate(
    template: MailTemplateId,
    role: MailRecipientRole,
    at: Date,
  ): Promise<boolean> {
    if (!this.redis) return true;
    const key = `mail:rate:${template}:${role}:${Math.floor(at.getTime() / HOUR_MS)}`;
    try {
      const used = await this.redis.incr(key);
      if (used === 1) await this.redis.expire(key, 3600);
      return used <= this.config.perHour;
    } catch {
      // Redis down: fail closed for real sends, open for the log transport.
      return this.transport.kind === 'log';
    }
  }

  private async record(
    template: MailTemplateId,
    role: MailRecipientRole,
    result: MailSendResult,
    code: string | null,
    ref: string | null | undefined,
    at: Date,
  ): Promise<void> {
    this.logger.log(
      `mail template=${template} role=${role} result=${result}${code ? ` code=${code}` : ''} transport=${this.transport.kind}`,
    );
    try {
      await this.log.create({
        template,
        recipientRole: role,
        result,
        transport: this.transport.kind,
        errorCode: code,
        ref: ref ?? null,
        at,
      });
    } catch {
      this.logger.warn(`mail log write failed template=${template}`);
    }
  }
}
