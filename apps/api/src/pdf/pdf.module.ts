import { Module } from '@nestjs/common';
import { ScheduleModule } from '../schedule/schedule.module';
import { SettingsModule } from '../settings/settings.module';
import { S140PdfController } from './s140-pdf.controller';
import { S140PdfService } from './s140-pdf.service';
import { S89Controller } from './s89.controller';
import { S89Service } from './s89.service';

@Module({
  imports: [ScheduleModule, SettingsModule],
  controllers: [S140PdfController, S89Controller],
  providers: [S140PdfService, S89Service],
  exports: [S140PdfService, S89Service],
})
export class PdfModule {}
