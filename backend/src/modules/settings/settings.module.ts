import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { RemoteConfigModule } from '../config/config.module';
import { InboxModule } from '../inbox/inbox.module';
import { ClockModule } from '../clock/clock.module';
import { AccountDataModule } from './account-data/account-data.module';
import { DataExport, DataExportSchema } from './schemas/data-export.schema';
import { DataExportRepository } from './repositories/data-export.repository';
import { DataExportService } from './data-export.service';
import { DataExportTaskService } from './jobs/data-export-task.service';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

/** M12 Settings and account management (canvas 7). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DataExport.name, schema: DataExportSchema },
    ]),
    forwardRef(() => GameSettingModule),
    forwardRef(() => InboxModule),
    RemoteConfigModule,
    ClockModule,
    AccountDataModule,
  ],
  controllers: [SettingsController],
  providers: [
    SettingsService,
    DataExportService,
    DataExportRepository,
    DataExportTaskService,
  ],
  exports: [SettingsService, DataExportService],
})
export class SettingsModule {}
