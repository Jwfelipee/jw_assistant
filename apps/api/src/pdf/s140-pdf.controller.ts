import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  S140PdfService,
  parseS140Format,
  parseS140Page,
  sendS140,
} from './s140-pdf.service';

@Controller()
export class S140PdfController {
  constructor(private readonly s140PdfService: S140PdfService) {}

  /** ?format=pdf|docx|png&page=N (png: uma imagem por página). */
  @Get('schedule/months/:yearMonth/s140')
  async export(
    @Param('yearMonth') yearMonth: string,
    @Query('format') format: string | undefined,
    @Query('page') page: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    sendS140(
      res,
      await this.s140PdfService.renderMonth(
        yearMonth,
        parseS140Format(format),
        parseS140Page(page),
      ),
    );
  }

  @Get('schedule/months/:yearMonth/s140.pdf')
  async pdf(@Param('yearMonth') yearMonth: string, @Res() res: Response) {
    sendS140(res, await this.s140PdfService.renderMonth(yearMonth, 'pdf'));
  }

  /** Mesmo conteúdo, editável no Word. */
  @Get('schedule/months/:yearMonth/s140.docx')
  async docx(@Param('yearMonth') yearMonth: string, @Res() res: Response) {
    sendS140(res, await this.s140PdfService.renderMonth(yearMonth, 'docx'));
  }
}
