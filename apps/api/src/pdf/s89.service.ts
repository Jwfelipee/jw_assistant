import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { prisma } from '@jw/database';
import { formatDateOnly } from '@jw/shared';
import { TtlCache } from './s89-cache';
import { buildS89Data, s89Filename, type S89Format } from './s89-model';
import { rasterizePdfToPng, renderS89Pdf } from './s89-render';

export type S89Result = {
  buffer: Buffer;
  filename: string;
  contentType: 'application/pdf' | 'image/png';
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 64;

@Injectable()
export class S89Service {
  /** Chave inclui o hash dos dados: mudar a designação invalida sozinho. */
  private readonly cache = new TtlCache<Buffer>(
    CACHE_TTL_MS,
    CACHE_MAX_ENTRIES,
  );

  /** Sempre marca o Salão principal. */
  async render(partId: string, format: S89Format): Promise<S89Result> {
    const part = await prisma.weekPart.findUnique({
      where: { id: partId },
      select: {
        week: {
          select: {
            meetingDate: true,
            parts: {
              include: {
                partType: true,
                slots: { include: { participant: { select: { name: true } } } },
              },
            },
          },
        },
      },
    });
    if (!part) {
      throw new NotFoundException('Parte não encontrada');
    }

    const meetingDate = formatDateOnly(part.week.meetingDate);
    const data = buildS89Data(
      {
        meetingDate,
        parts: part.week.parts.map((p) => ({
          id: p.id,
          partTypeCode: p.partType.code,
          partTypeLabel: p.partType.label,
          title: p.title,
          sortOrder: p.sortOrder,
          topic: p.topic,
          countsAsMinistryPractice: p.partType.countsAsMinistryPractice,
          slots: p.slots.map((s) => ({
            role: s.role,
            participantName: s.participant?.name ?? null,
          })),
        })),
      },
      partId,
    );
    if (!data) {
      throw new BadRequestException(
        'O S-89 só está disponível para partes de estudante',
      );
    }
    if (!data.name) {
      throw new BadRequestException(
        'Designe o participante antes de exportar o S-89',
      );
    }

    const hash = createHash('sha1').update(JSON.stringify(data)).digest('hex');
    const key = `${partId}:${format}:${hash}`;
    let buffer = this.cache.get(key);
    if (!buffer) {
      const pdfKey = `${partId}:pdf:${hash}`;
      let pdf = this.cache.get(pdfKey);
      if (!pdf) {
        pdf = await renderS89Pdf(data);
        this.cache.set(pdfKey, pdf);
      }
      buffer = format === 'png' ? await rasterizePdfToPng(pdf) : pdf;
      this.cache.set(key, buffer);
    }

    return {
      buffer,
      filename: s89Filename(meetingDate, data, format),
      contentType: format === 'png' ? 'image/png' : 'application/pdf',
    };
  }
}

const FORMATS: S89Format[] = ['pdf', 'png'];

export function parseS89Format(value: string | undefined): S89Format {
  const format = (value ?? 'pdf') as S89Format;
  if (!FORMATS.includes(format)) {
    throw new BadRequestException('format deve ser pdf ou png');
  }
  return format;
}

export function sendS89(res: Response, result: S89Result): void {
  res.setHeader('Content-Type', result.contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${result.filename}"`,
  );
  res.setHeader('Content-Length', result.buffer.length);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(result.buffer);
}
