import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminAuditService } from './admin-audit.service';
import { AdminAuditRepository } from './repositories/admin-audit.repository';
import { AdminAudit, AdminAuditSchema } from './schemas/admin-audit.schema';

/**
 * Global so `AdminAuditInterceptor` (applied by `@AdminOnly` in any module)
 * and config services can reach the audit log without extra imports.
 */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AdminAudit.name, schema: AdminAuditSchema },
    ]),
  ],
  providers: [AdminAuditService, AdminAuditRepository],
  exports: [AdminAuditService],
})
export class AdminAuditModule {}
