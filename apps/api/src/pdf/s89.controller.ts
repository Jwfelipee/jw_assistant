import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { S89Service, parseS89Format, sendS89 } from './s89.service';

@Controller()
export class S89Controller {
  constructor(private readonly s89Service: S89Service) {}

  @Get('parts/:partId/s89')
  async download(
    @Param('partId') partId: string,
    @Query('format') format: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    sendS89(res, await this.s89Service.render(partId, parseS89Format(format)));
  }
}
