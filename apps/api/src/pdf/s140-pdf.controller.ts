import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { S140PdfService, type S140Format } from './s140-pdf.service';

@Controller()
export class S140PdfController {
  constructor(private readonly s140PdfService: S140PdfService) {}

  @Get('schedule/months/:yearMonth/s140.pdf')
  pdf(@Param('yearMonth') yearMonth: string, @Res() res: Response) {
    return this.send(yearMonth, 'pdf', res);
  }

  /** Mesmo conteúdo, editável no Word. */
  @Get('schedule/months/:yearMonth/s140.docx')
  docx(@Param('yearMonth') yearMonth: string, @Res() res: Response) {
    return this.send(yearMonth, 'docx', res);
  }

  private async send(
    yearMonth: string,
    format: S140Format,
    res: Response,
  ): Promise<void> {
    const { buffer, filename, contentType } =
      await this.s140PdfService.renderMonth(yearMonth, format);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }
}
