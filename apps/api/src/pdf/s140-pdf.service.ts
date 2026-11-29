import { BadRequestException, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { PDFDocument } from 'pdf-lib';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatYearMonth } from '@jw/shared';
import { ScheduleService } from '../schedule/schedule.service';
import { SettingsService } from '../settings/settings.service';
import { docxToPdf } from './docx-to-pdf';
import { fillS140Docx } from './s140-docx';
import { buildS140DocxData, s140Filename } from './s140-model';
import { TtlCache } from './s89-cache';
import { rasterizePdfToPng } from './s89-render';

export type S140Format = 'pdf' | 'docx' | 'png';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type S140PdfResult = {
  buffer: Buffer;
  filename: string;
  contentType: 'application/pdf' | 'image/png' | typeof DOCX_MIME;
  /** Total de páginas do PDF (só no formato png). */
  pageCount?: number;
};

/** Resolução das imagens das páginas (carta → 1275 x 1650 px). */
const PNG_DPI = 150;
const FORMATS: S140Format[] = ['pdf', 'docx', 'png'];

export function parseS140Format(value: string | undefined): S140Format {
  const format = (value ?? 'pdf') as S140Format;
  if (!FORMATS.includes(format)) {
    throw new BadRequestException('format deve ser pdf, docx ou png');
  }
  return format;
}

export function parseS140Page(value: string | undefined): number {
  const page = value === undefined ? 1 : Number(value);
  if (!Number.isInteger(page) || page < 1) {
    throw new BadRequestException('page deve ser um número a partir de 1');
  }
  return page;
}

export function sendS140(res: Response, result: S140PdfResult): void {
  res.setHeader('Content-Type', result.contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${result.filename}"`,
  );
  res.setHeader('Content-Length', result.buffer.length);
  res.setHeader('Cache-Control', 'private, no-store');
  if (result.pageCount !== undefined) {
    res.setHeader('X-Page-Count', String(result.pageCount));
  }
  res.send(result.buffer);
}

const TEMPLATE_FILE = 'S-140_T.docx';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 48;

let templateCache: Buffer | null = null;

function loadTemplate(): Buffer {
  if (templateCache) return templateCache;
  const candidates = [
    resolve(process.cwd(), 'assets', TEMPLATE_FILE),
    resolve(__dirname, '..', '..', 'assets', TEMPLATE_FILE),
    resolve(__dirname, '..', '..', '..', 'assets', TEMPLATE_FILE),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) {
    throw new Error(
      `Modelo ${TEMPLATE_FILE} não encontrado em apps/api/assets`,
    );
  }
  templateCache = readFileSync(found);
  return templateCache;
}

@Injectable()
export class S140PdfService {
  /** Chave inclui o hash dos dados: mudar a programação invalida sozinho. */
  private readonly cache = new TtlCache<Buffer>(
    CACHE_TTL_MS,
    CACHE_MAX_ENTRIES,
  );

  private readonly pageCounts = new TtlCache<number>(
    CACHE_TTL_MS,
    CACHE_MAX_ENTRIES,
  );

  constructor(
    private readonly scheduleService: ScheduleService,
    private readonly settingsService: SettingsService,
  ) {}

  async renderMonth(
    yearMonth: string,
    format: S140Format = 'pdf',
    page = 1,
  ): Promise<S140PdfResult> {
    const [month, settings] = await Promise.all([
      this.scheduleService.getMonth(yearMonth),
      this.settingsService.get(),
    ]);
    const ym = formatYearMonth(month.year, month.month);

    const data = buildS140DocxData(
      {
        yearMonth: ym,
        weeks: month.weeks.map((week) => ({
          meetingDate: week.meetingDate,
          weekStartDate: week.weekStartDate,
          parts: week.parts.map((part) => ({
            partTypeCode: part.partTypeCode,
            partTypeLabel: part.partTypeLabel,
            title: part.title,
            sortOrder: part.sortOrder,
            topic: part.topic,
            slots: part.slots.map((slot) => ({
              role: slot.role,
              participantName: slot.participantName,
            })),
          })),
        })),
      },
      settings.congregationName,
    );

    const hash = createHash('sha1').update(JSON.stringify(data)).digest('hex');
    const docxKey = `${ym}:docx:${hash}`;
    let docx = this.cache.get(docxKey);
    if (!docx) {
      docx = await fillS140Docx(loadTemplate(), data);
      this.cache.set(docxKey, docx);
    }

    if (format === 'docx') {
      return {
        buffer: docx,
        filename: s140Filename(ym, 'docx'),
        contentType: DOCX_MIME,
      };
    }

    const pdfKey = `${ym}:pdf:${hash}`;
    let pdf = this.cache.get(pdfKey);
    if (!pdf) {
      pdf = await docxToPdf(docx);
      this.cache.set(pdfKey, pdf);
    }
    if (format === 'pdf') {
      return {
        buffer: pdf,
        filename: s140Filename(ym, 'pdf'),
        contentType: 'application/pdf',
      };
    }

    const countKey = `${ym}:pages:${hash}`;
    let pageCount = this.pageCounts.get(countKey);
    if (pageCount === undefined) {
      pageCount = (await PDFDocument.load(pdf)).getPageCount();
      this.pageCounts.set(countKey, pageCount);
    }
    if (page > pageCount) {
      throw new BadRequestException(
        `O S-140 de ${ym} tem ${pageCount} página(s).`,
      );
    }
    const pngKey = `${ym}:png${page}:${hash}`;
    let png = this.cache.get(pngKey);
    if (!png) {
      png = await rasterizePdfToPng(pdf, PNG_DPI, page);
      this.cache.set(pngKey, png);
    }
    return {
      buffer: png,
      filename: `S-140-${ym}-p${page}.png`,
      contentType: 'image/png',
      pageCount,
    };
  }
}
