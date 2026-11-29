import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { S89Room, type S89Format } from './s89-model';
import { S89Service } from './s89.service';

const FORMATS: S89Format[] = ['pdf', 'png'];
const ROOMS = Object.values(S89Room) as string[];

@Controller()
export class S89Controller {
  constructor(private readonly s89Service: S89Service) {}

  @Get('parts/:partId/s89')
  async download(
    @Param('partId') partId: string,
    @Query('format') formatParam: string | undefined,
    @Query('room') roomParam: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const format = (formatParam ?? 'pdf') as S89Format;
    if (!FORMATS.includes(format)) {
      throw new BadRequestException('format deve ser pdf ou png');
    }
    const room = (roomParam ?? S89Room.MAIN) as S89Room;
    if (!ROOMS.includes(room)) {
      throw new BadRequestException('room deve ser principal, b ou c');
    }

    const { buffer, filename, contentType } = await this.s89Service.render(
      partId,
      format,
      room,
    );

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }
}
