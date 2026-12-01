import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LogMailTransport, SmtpMailTransport } from './mail-transports';
import {
  MAIL_TRANSPORT,
  MAILER_CONFIG,
  type MailerConfig,
  readMailerConfig,
} from './mailer.config';
import { MailerService } from './mailer.service';
import { MailSendLog, MailSendLogSchema } from './schemas/mail-send-log.schema';

/**
 * BF34b NEW-5: staff mailer. Global so the ranked-activation, design-change
 * and kill-switch code can send without extra imports.
 */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MailSendLog.name, schema: MailSendLogSchema },
    ]),
  ],
  providers: [
    { provide: MAILER_CONFIG, useFactory: () => readMailerConfig(process.env) },
    {
      provide: MAIL_TRANSPORT,
      inject: [MAILER_CONFIG],
      useFactory: (config: MailerConfig) =>
        config.transport === 'smtp' && config.smtp && config.from
          ? new SmtpMailTransport(config.smtp, config.from)
          : new LogMailTransport(),
    },
    MailerService,
  ],
  exports: [MailerService],
})
export class MailerModule {}
