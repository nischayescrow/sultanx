import { forwardRef, Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '@/modules/user/user.module';
import { AuditController } from './audit.controller';
import { AuditQueryService } from './audit-query.service';
import { AuditService } from './audit.service';
import { AuditRepository } from './repositories/audit.repository';
import { Audit, AuditSchema } from './schemas/audit.schema';

/** Global so any module can call `AuditService.record()`. */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Audit.name, schema: AuditSchema }]),
    forwardRef(() => UserModule),
  ],
  controllers: [AuditController],
  providers: [AuditService, AuditQueryService, AuditRepository],
  exports: [AuditService],
})
export class AuditModule {}
