import { Module } from '@nestjs/common';
import { PdfModule } from '../pdf/pdf.module';
import { ScheduleModule } from '../schedule/schedule.module';
import { SettingsModule } from '../settings/settings.module';
import { PublicScheduleController } from './public-schedule.controller';
import { PublicScheduleService } from './public-schedule.service';

@Module({
  imports: [SettingsModule, ScheduleModule, PdfModule],
  controllers: [PublicScheduleController],
  providers: [PublicScheduleService],
})
export class PublicScheduleModule {}
