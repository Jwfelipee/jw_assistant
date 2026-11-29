import { writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { TtlCache } from './s89-cache';
import {
  S89Room,
  buildS89Data,
  s89Filename,
  type S89WeekInput,
} from './s89-model';
import { rasterizePdfToPng, renderS89Pdf } from './s89-render';

const week: S89WeekInput = {
  meetingDate: '2026-12-03',
  parts: [
    {
      id: 'tesouros',
      partTypeCode: 'TESOUROS',
      partTypeLabel: 'Tesouros',
      title: '',
      sortOrder: 10,
      topic: 'TREASURES',
      countsAsMinistryPractice: false,
      slots: [{ role: 'TITULAR', participantName: 'Ancião' }],
    },
    {
      id: 'joias',
      partTypeCode: 'JOIAS',
      partTypeLabel: 'Joias',
      title: '',
      sortOrder: 11,
      topic: 'TREASURES',
      countsAsMinistryPractice: false,
      slots: [{ role: 'TITULAR', participantName: 'Servo' }],
    },
    {
      id: 'leitura',
      partTypeCode: 'LEITURA_BIBLIA',
      partTypeLabel: 'Leitura',
      title: '',
      sortOrder: 12,
      topic: 'TREASURES',
      countsAsMinistryPractice: true,
      slots: [{ role: 'TITULAR', participantName: 'Pedro Álvares' }],
    },
    {
      id: 'iniciando',
      partTypeCode: 'FSM_INICIANDO',
      partTypeLabel: 'Iniciando conversas',
      title: 'De casa em casa',
      sortOrder: 20,
      topic: 'MINISTRY',
      countsAsMinistryPractice: true,
      slots: [
        { role: 'TITULAR', participantName: 'Maria da Conceição' },
        { role: 'AJUDANTE', participantName: 'Joana Sá' },
      ],
    },
    {
      id: 'nvc',
      partTypeCode: 'NVC_VIDA_CRISTA',
      partTypeLabel: 'Vida cristã',
      title: '',
      sortOrder: 30,
      topic: 'CHRISTIAN_LIFE',
      countsAsMinistryPractice: false,
      slots: [{ role: 'TITULAR', participantName: 'Irmão' }],
    },
  ],
};

describe('buildS89Data', () => {
  it('preenche titular, ajudante, data e número da parte', () => {
    expect(buildS89Data(week, 'iniciando', S89Room.MAIN)).toEqual({
      name: 'Maria da Conceição',
      assistant: 'Joana Sá',
      date: '03/12/2026',
      partNumber: '4. Iniciando conversas',
      room: S89Room.MAIN,
    });
  });

  it('numera a leitura da Bíblia como parte 3', () => {
    expect(buildS89Data(week, 'leitura', S89Room.B)?.partNumber).toBe(
      '3. Leitura da Bíblia',
    );
  });

  it('recusa partes que não são de estudante', () => {
    expect(buildS89Data(week, 'nvc', S89Room.MAIN)).toBeNull();
    expect(buildS89Data(week, 'tesouros', S89Room.MAIN)).toBeNull();
  });

  it('gera nome de arquivo sem acentos', () => {
    const data = buildS89Data(week, 'iniciando', S89Room.MAIN)!;
    expect(s89Filename('2026-12-03', data, 'png')).toBe(
      'S-89-2026-12-03-Maria-da-Conceicao.png',
    );
  });
});

describe('renderS89Pdf', () => {
  it('gera um PDF de uma página sem campos de formulário', async () => {
    const data = buildS89Data(week, 'iniciando', S89Room.C)!;
    const pdf = await renderS89Pdf(data);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getForm().getFields()).toHaveLength(0);
    if (process.env.S89_DEBUG_OUT) {
      writeFileSync(`${process.env.S89_DEBUG_OUT}.pdf`, pdf);
      writeFileSync(
        `${process.env.S89_DEBUG_OUT}.png`,
        await rasterizePdfToPng(pdf),
      );
    }
  });
});

describe('TtlCache', () => {
  it('expira itens e respeita o limite', () => {
    let now = 0;
    const cache = new TtlCache<string>(100, 2, () => now);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.get('a');
    cache.set('c', '3');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('1');
    now = 200;
    expect(cache.get('a')).toBeUndefined();
  });
});
