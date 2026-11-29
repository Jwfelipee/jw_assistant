import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';
import { S89Room, type S89Data } from './s89-model';

const TEMPLATE_FILE = 'S-89_T.pdf';

/**
 * Retângulos dos campos do formulário original (pontos PDF, origem embaixo à
 * esquerda). O AcroForm do S-89 tem os widgets soltos (Fields vazio), então o
 * texto é desenhado direto na página e os widgets são removidos.
 */
const FIELD_RECTS = {
  name: { x1: 49.99, y1: 264.4, x2: 228.85 },
  assistant: { x1: 70.31, y1: 241.0, x2: 228.85 },
  date: { x1: 44.52, y1: 217.89, x2: 228.85 },
  partNumber: { x1: 116.52, y1: 194.69, x2: 228.85 },
} as const;

const ROOM_CHECKBOX: Record<S89Room, { x: number; y: number; size: number }> = {
  [S89Room.MAIN]: { x: 24.5, y: 140.81, size: 10.56 },
  [S89Room.B]: { x: 24.5, y: 126.67, size: 10.46 },
  [S89Room.C]: { x: 24.5, y: 112.53, size: 10.46 },
};

const FONT_SIZE = 10;
const MIN_FONT_SIZE = 6;
const TEXT_PADDING = 3;
const BASELINE_OFFSET = 4;
/** Resolução do PNG (~ 1000 x 1335 px para a página de 241 x 320 pt). */
const PNG_DPI = 300;

let templateCache: Buffer | null = null;

function templatePath(): string {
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
  return found;
}

function loadTemplate(): Buffer {
  templateCache ??= readFileSync(templatePath());
  return templateCache;
}

export async function renderS89Pdf(data: S89Data): Promise<Buffer> {
  const doc = await PDFDocument.load(loadTemplate());
  const page = doc.getPage(0);

  // Remove widgets (vazios) e o AcroForm para o resultado ficar "achatado".
  page.node.delete(PDFName.of('Annots'));
  doc.catalog.delete(PDFName.of('AcroForm'));

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const dingbats = await doc.embedFont(StandardFonts.ZapfDingbats);
  const color = rgb(0, 0, 0);

  const entries: [keyof typeof FIELD_RECTS, string][] = [
    ['name', data.name],
    ['assistant', data.assistant],
    ['date', data.date],
    ['partNumber', data.partNumber],
  ];
  for (const [key, text] of entries) {
    if (!text) continue;
    const rect = FIELD_RECTS[key];
    const maxWidth = rect.x2 - rect.x1 - TEXT_PADDING * 2;
    let size = FONT_SIZE;
    while (
      size > MIN_FONT_SIZE &&
      font.widthOfTextAtSize(text, size) > maxWidth
    ) {
      size -= 0.5;
    }
    page.drawText(text, {
      x: rect.x1 + TEXT_PADDING,
      y: rect.y1 + BASELINE_OFFSET,
      size,
      font,
      color,
    });
  }

  const box = ROOM_CHECKBOX[data.room];
  const checkSize = box.size * 0.8;
  const check = '✔';
  page.drawText(check, {
    x: box.x + (box.size - dingbats.widthOfTextAtSize(check, checkSize)) / 2,
    y: box.y + box.size * 0.2,
    size: checkSize,
    font: dingbats,
    color,
  });

  return Buffer.from(await doc.save());
}

/** Rasteriza uma página do PDF (padrão: 1ª) em PNG via pdftoppm, sem disco. */
export function rasterizePdfToPng(
  pdf: Buffer,
  dpi = PNG_DPI,
  page = 1,
): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('pdftoppm', [
      '-png',
      '-r',
      String(dpi),
      '-singlefile',
      '-f',
      String(page),
      '-l',
      String(page),
      '-',
    ]);
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.on('data', (c: Buffer) => err.push(c));
    child.on('error', (e) =>
      reject(
        new Error(
          `Não foi possível executar o pdftoppm (instale poppler-utils): ${e.message}`,
        ),
      ),
    );
    child.on('close', (code) => {
      if (code === 0 && out.length > 0) {
        resolvePromise(Buffer.concat(out));
      } else {
        reject(
          new Error(
            `pdftoppm falhou (código ${code}): ${Buffer.concat(err).toString()}`,
          ),
        );
      }
    });
    child.stdin.end(pdf);
  });
}
