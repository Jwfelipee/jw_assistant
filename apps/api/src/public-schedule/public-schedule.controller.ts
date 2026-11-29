import { Controller, Get, Header, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import {
  S140PdfService,
  parseS140Format,
  parseS140Page,
  sendS140,
} from '../pdf/s140-pdf.service';
import { S89Service, parseS89Format, sendS89 } from '../pdf/s89.service';
import { PublicScheduleService } from './public-schedule.service';

@Controller('public/schedule')
export class PublicScheduleController {
  constructor(
    private readonly publicScheduleService: PublicScheduleService,
    private readonly s89Service: S89Service,
    private readonly s140PdfService: S140PdfService,
  ) {}

  /** S-140 do mês dos links mensais ativos: ?format=pdf|docx|png&page=N */
  @Public()
  @Get(':slug/s140')
  async s140(
    @Param('slug') slug: string,
    @Query('format') format: string | undefined,
    @Query('page') page: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const parsedFormat = parseS140Format(format);
    const parsedPage = parseS140Page(page);
    const yearMonth = await this.publicScheduleService.monthForSlug(slug);
    sendS140(
      res,
      await this.s140PdfService.renderMonth(
        yearMonth,
        parsedFormat,
        parsedPage,
      ),
    );
  }

  /** S-89 de uma parte visível em algum link público ativo. */
  @Public()
  @Get('parts/:partId/s89')
  async s89(
    @Param('partId') partId: string,
    @Query('format') format: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const parsed = parseS89Format(format);
    await this.publicScheduleService.assertPartIsPublic(partId);
    sendS89(res, await this.s89Service.render(partId, parsed));
  }

  @Public()
  @Get('esta-semana')
  @Header('Cache-Control', 'public, max-age=60')
  currentWeek() {
    return this.publicScheduleService.getCurrentWeek();
  }

  @Public()
  @Get('proxima-semana')
  @Header('Cache-Control', 'public, max-age=60')
  nextWeek() {
    return this.publicScheduleService.getNextWeek();
  }

  @Public()
  @Get('este-mes')
  @Header('Cache-Control', 'public, max-age=60')
  currentMonth() {
    return this.publicScheduleService.getCurrentMonth();
  }

  @Public()
  @Get('proximo-mes')
  @Header('Cache-Control', 'public, max-age=60')
  nextMonth() {
    return this.publicScheduleService.getNextMonth();
  }
}
