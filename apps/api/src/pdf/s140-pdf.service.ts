import { Injectable } from '@nestjs/common';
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

export type S140Format = 'pdf' | 'docx';

export type S140PdfResult = {
  buffer: Buffer;
  filename: string;
  contentType:
    | 'application/pdf'
    | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
};

const TEMPLATE_FILE = 'S-140_T.docx';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 24;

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

  constructor(
    private readonly scheduleService: ScheduleService,
    private readonly settingsService: SettingsService,
  ) {}

  async renderMonth(
    yearMonth: string,
    format: S140Format = 'pdf',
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
        contentType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };
    }

    const pdfKey = `${ym}:pdf:${hash}`;
    let pdf = this.cache.get(pdfKey);
    if (!pdf) {
      pdf = await docxToPdf(docx);
      this.cache.set(pdfKey, pdf);
    }
    return {
      buffer: pdf,
      filename: s140Filename(ym, 'pdf'),
      contentType: 'application/pdf',
    };
  }
}
