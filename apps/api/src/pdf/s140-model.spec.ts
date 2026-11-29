import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { AssignmentRole, PartTopic } from '@jw/shared';
import { docxToPdf } from './docx-to-pdf';
import { fillS140Docx, formatNames } from './s140-docx';
import {
  buildS140DocxData,
  buildS140Week,
  formatAssignees,
  formatMeetingDateShort,
  s140Filename,
  type S140PartInput,
  type S140WeekInput,
} from './s140-model';

const T = AssignmentRole.TITULAR;
const A = AssignmentRole.AJUDANTE;

function part(
  partTypeCode: string,
  topic: PartTopic,
  sortOrder: number,
  slots: [string, string | null][],
  extra: Partial<S140PartInput> = {},
): S140PartInput {
  return {
    partTypeCode,
    partTypeLabel: extra.partTypeLabel ?? partTypeCode,
    title: extra.title ?? '',
    sortOrder,
    topic,
    slots: slots.map(([role, participantName]) => ({ role, participantName })),
  };
}

function week(
  meetingDate: string,
  ministryCount = 3,
  names: Record<string, string | null> = {},
): S140WeekInput {
  const n = (k: string) => (k in names ? names[k] : k);
  const ministry = Array.from({ length: ministryCount }, (_, i) =>
    part(
      `FSM_${i}`,
      PartTopic.MINISTRY,
      20 + i,
      [
        [T, n(`Estudante ${i + 1}`)],
        [A, n(`Ajudante ${i + 1}`)],
      ],
      {
        partTypeLabel:
          i === 0 ? 'Iniciando conversas' : 'Cultivando o interesse',
      },
    ),
  );
  return {
    meetingDate,
    weekStartDate: meetingDate,
    parts: [
      part('PRESIDENTE', PartTopic.OUT_OF_TOPIC, 0, [[T, n('Presidente')]]),
      part('ORACAO_INICIAL', PartTopic.OUT_OF_TOPIC, 1, [[T, n('Oração I')]]),
      part('TESOUROS', PartTopic.TREASURES, 10, [[T, n('Tesouros')]], {
        partTypeLabel: 'Tesouros da Palavra de Deus',
        title: 'Por que não temos medo de pregar?',
      }),
      part('JOIAS', PartTopic.TREASURES, 11, [[T, n('Joias')]]),
      part('LEITURA_BIBLIA', PartTopic.TREASURES, 12, [[T, n('Leitor B')]]),
      ...ministry,
      part('NVC_NECESSIDADES', PartTopic.CHRISTIAN_LIFE, 30, [[T, n('NVC')]], {
        partTypeLabel: 'Necessidades locais',
      }),
      part('ESTUDO_BIBLICO', PartTopic.CHRISTIAN_LIFE, 40, [
        [AssignmentRole.DIRIGENTE, n('Dirigente')],
        [AssignmentRole.LEITOR, n('Leitor')],
      ]),
      part('ORACAO_FINAL', PartTopic.OUT_OF_TOPIC, 99, [[T, n('Oração F')]]),
    ],
  };
}

const TEMPLATE = readFileSync(resolve(__dirname, '../../assets/S-140_T.docx'));

async function documentText(docx: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(docx);
  const xml = await zip.file('word/document.xml')!.async('string');
  return [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
    .map((m) => m[1])
    .join('');
}

describe('s140-model', () => {
  it('formata data dd/mm/aaaa em UTC', () => {
    expect(formatMeetingDateShort('2026-12-10')).toBe('10/12/2026');
  });

  it('monta dupla titular/ajudante com marcador na vaga aberta', () => {
    expect(
      formatAssignees([
        { role: T, participantName: 'Ana' },
        { role: A, participantName: null },
      ]),
    ).toBe('Ana/[Nome]');
    expect(formatAssignees([{ role: T, participantName: null }])).toBeNull();
  });

  it('separa as partes da semana como o modelo espera', () => {
    const w = buildS140Week(week('2026-12-10'));
    expect(w.date).toBe('10/12/2026');
    expect(w.treasures).toEqual({
      theme: 'Por que não temos medo de pregar?',
      names: 'Tesouros',
    });
    expect(w.ministry).toHaveLength(3);
    expect(w.ministry[0]).toEqual({
      theme: 'Iniciando conversas',
      names: 'Estudante 1/Ajudante 1',
    });
    expect(w.christianLife).toEqual([
      { theme: 'Necessidades locais', names: 'NVC' },
    ]);
    expect(w.study).toBe('Dirigente/Leitor');
  });

  it('ordena as semanas pela data da reunião', () => {
    const data = buildS140DocxData(
      { yearMonth: '2026-12', weeks: [week('2026-12-17'), week('2026-12-10')] },
      '  Central  ',
    );
    expect(data.congregationName).toBe('Central');
    expect(data.weeks.map((w) => w.date)).toEqual(['10/12/2026', '17/12/2026']);
  });

  it('gera nomes de arquivo', () => {
    expect(s140Filename('2026-12', 'pdf')).toBe('S-140-2026-12.pdf');
    expect(s140Filename('2026-12', 'docx')).toBe('S-140-2026-12.docx');
  });
});

describe('fillS140Docx', () => {
  it('usa "Nome / Nome" nas duplas', () => {
    expect(formatNames('A/B')).toBe('A / B');
  });

  it('preenche o modelo e remove Sala B, rótulos e semanas extras', async () => {
    const data = buildS140DocxData(
      {
        yearMonth: '2026-12',
        weeks: [week('2026-12-10'), week('2026-12-17', 4)],
      },
      'Central de Lorena',
    );
    const text = await documentText(await fillS140Docx(TEMPLATE, data));

    expect(text).toContain('Central de Lorena');
    expect(text).toContain('10/12/2026 | LEITURA SEMANAL DA BÍBLIA');
    expect(text).toContain('17/12/2026 | LEITURA SEMANAL DA BÍBLIA');
    expect(text).toContain('1. Por que não temos medo de pregar?');
    expect(text).toContain('4. Iniciando conversas');
    expect(text).toContain('7. Cultivando o interesse'); // 4ª parte da 2ª semana
    expect(text).toContain('Estudante 1 / Ajudante 1');
    expect(text).toContain('8. Necessidades locais');
    expect(text).toContain('9. Estudo bíblico de congregação');
    expect(text).toContain('Dirigente / Leitor');
    expect(text).toContain('Dirigente/leitor:');
    expect(text).not.toContain('Sala B');
    expect(text).not.toContain('Estudante:');
    expect(text).not.toContain('Estudante/ajudante:');
    expect(text).not.toContain('[DATA]');
    expect(text).not.toContain('[Tema]');
    // Só 2 semanas: as outras 3 do modelo somem.
    expect(text.match(/LEITURA SEMANAL DA BÍBLIA/g)).toHaveLength(2);
    // Dados que o app ainda não tem ficam só com o rótulo.
    expect(text).toContain('Cântico');
    expect(text).not.toContain('[número]');
    expect(text).not.toContain('X min)');
    // Horários ainda não calculados: mantém o "0:00" do modelo.
    expect(text).toContain('0:00');
    // Minutos conhecidos continuam.
    expect(text).toContain('(10 min)');
    expect(text).toContain('(30 min)');
  });

  it('usa "Tesouros da Palavra de Deus" quando a parte 1 não tem tema', async () => {
    const w = week('2026-12-10');
    w.parts = w.parts.map((p) =>
      p.partTypeCode === 'TESOUROS' ? { ...p, title: '' } : p,
    );
    const data = buildS140DocxData({ yearMonth: '2026-12', weeks: [w] }, 'C');
    expect(data.weeks[0].treasures.theme).toBe('Tesouros da Palavra de Deus');
    const text = await documentText(await fillS140Docx(TEMPLATE, data));
    expect(text).toContain('1. Tesouros da Palavra de Deus');
  });

  it('quebra a página antes do cabeçalho da 3ª e da 5ª semana', async () => {
    const pageBreaks = async (n: number) => {
      const data = buildS140DocxData(
        {
          yearMonth: '2026-12',
          weeks: Array.from({ length: n }, (_, i) =>
            week(`2026-12-${String(3 + i * 7).padStart(2, '0')}`),
          ),
        },
        'C',
      );
      const zip = await JSZip.loadAsync(await fillS140Docx(TEMPLATE, data));
      const xml = await zip.file('word/document.xml')!.async('string');
      return {
        breaks: (xml.match(/<w:br w:type="page"\/>/g) ?? []).length,
        tables: (xml.match(/<w:tbl>/g) ?? []).length,
        headers: (xml.match(/>C</g) ?? []).length,
      };
    };
    expect(await pageBreaks(2)).toEqual({ breaks: 0, tables: 1, headers: 1 });
    expect(await pageBreaks(4)).toEqual({ breaks: 1, tables: 2, headers: 2 });
    expect(await pageBreaks(5)).toEqual({ breaks: 2, tables: 3, headers: 3 });
  });

  it('clona linhas quando há mais partes que o modelo', async () => {
    const data = buildS140DocxData(
      { yearMonth: '2026-12', weeks: [week('2026-12-10', 5)] },
      'C',
    );
    const text = await documentText(await fillS140Docx(TEMPLATE, data));
    expect(text).toContain('8. Cultivando o interesse');
    expect(text).toContain('9. Necessidades locais');
    expect(text).toContain('10. Estudo bíblico de congregação');
  });

  it('mantém o marcador do modelo nas vagas em aberto', async () => {
    const data = buildS140DocxData(
      {
        yearMonth: '2026-12',
        weeks: [week('2026-12-10', 3, { Presidente: null, Tesouros: null })],
      },
      'C',
    );
    const text = await documentText(await fillS140Docx(TEMPLATE, data));
    expect(text).toContain('Presidente:[Nome]');
  });

  it('recusa meses sem semanas ou com mais de 5', async () => {
    await expect(
      fillS140Docx(TEMPLATE, { congregationName: 'C', weeks: [] }),
    ).rejects.toThrow('1 a 5 semanas');
  });

  // Conversão real com LibreOffice: rode com S140_DEBUG_OUT=<prefixo>.
  const debugOut = process.env.S140_DEBUG_OUT;
  (debugOut ? it : it.skip)(
    'converte para PDF com o LibreOffice',
    async () => {
      const data = buildS140DocxData(
        {
          yearMonth: '2026-12',
          weeks: ['10', '17', '24', '31'].map((d, i) =>
            week(`2026-12-${d}`, i === 1 ? 4 : 3),
          ),
        },
        'Central de Lorena',
      );
      const docx = await fillS140Docx(TEMPLATE, data);
      const pdf = await docxToPdf(docx);
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      writeFileSync(`${debugOut}.docx`, docx);
      writeFileSync(`${debugOut}.pdf`, pdf);
    },
    120_000,
  );
});
