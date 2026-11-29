import JSZip from 'jszip';

/**
 * Preenche o modelo oficial S-140_T.docx mantendo a formatação original.
 * Porte da lógica do skill `preencher-s140` (fill_s140.py), com as regras de
 * formatação aprovadas: sem Sala B, sem rótulos "Estudante:", nomes em dupla
 * como "Nome / Nome", partes inexistentes removidas e coluna de horário mais
 * larga. Dados que o app ainda não tem ficam só com o rótulo: "Cântico" sem
 * número, partes sem "(X min)" e horários em branco. Cada página (2 semanas)
 * começa com quebra de página, para o cabeçalho não escorregar para a
 * página anterior.
 */

export type S140DocxPart = {
  /** Tema sem número; null mantém o marcador "[Tema]" do modelo. */
  theme: string | null;
  /** Nome ou dupla ("A/B"); null mantém o marcador do modelo. */
  names: string | null;
};

export type S140DocxWeek = {
  /** dd/mm/aaaa */
  date: string;
  president: string | null;
  openingPrayer: string | null;
  closingPrayer: string | null;
  treasures: S140DocxPart;
  gems: string | null;
  bibleReading: string | null;
  ministry: S140DocxPart[];
  christianLife: S140DocxPart[];
  study: string | null;
};

export type S140DocxData = {
  congregationName: string;
  weeks: S140DocxWeek[];
};

// ------------------------------------------------------------ layout do modelo
// O modelo tem 5 blocos de semana numa única tabela de 128 linhas.
const EXPECTED_ROWS = 128;
const MAX_WEEKS = 5;
/** semana(idx) -> linha do cabeçalho com o nome da congregação */
const HEADER_ROWS: Record<number, number> = { 0: 0, 2: 51, 4: 102 };
const DATE_ROWS = [2, 27, 53, 78, 104];
/** linha vazia usada como espaçador entre semanas */
const SPACER_TEMPLATE_ROW = 26;
// deslocamentos relativos à linha da data
const O_DATA = 0;
const O_CONSELHEIRO = 1;
const O_CANT1 = 3;
const O_COMENT = 4;
const O_TES_HDR = 6;
const O_P1 = 7;
const O_JOIAS = 8;
const O_LEITURA = 9;
const O_MIN_HDR = 11;
const O_MIN = 12; // 4 linhas de ministério: 12..15
const MIN_ROWS = 4;
const O_CANT2 = 18;
const O_VC = 19; // 2 linhas de vida cristã: 19..20
const VC_ROWS = 2;
const O_ESTUDO = 21;
const O_FINAIS = 22;
const O_CANT3 = 23;
/** Linhas com horário (coluna 0), em branco enquanto o app não calcula. */
const TIMED_OFFSETS = [
  O_CANT1,
  O_COMENT,
  O_P1,
  O_JOIAS,
  O_LEITURA,
  O_CANT2,
  O_ESTUDO,
  O_FINAIS,
  O_CANT3,
];
const SONG_LABEL = 'Cântico';
/** Parágrafo mínimo com quebra de página, entre as tabelas de cada página. */
const PAGE_BREAK =
  '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>' +
  '<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>' +
  '<w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:br w:type="page"/></w:r></w:p>';
/** twips somados à coluna de horário (senão "19:30" quebra linha) */
const TIME_COL_EXTRA = 200;

const T_RE = /(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g;
const ROW_RE = /<w:tr\b[\s\S]*?<\/w:tr>/g;
const CELL_RE = /<w:tc>[\s\S]*?<\/w:tc>/g;
const PARA_RE = /<w:p\b[\s\S]*?<\/w:p>/g;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 'Fulano/Ciclano' -> 'Fulano / Ciclano' (padrão aprovado). */
export function formatNames(s: string): string {
  return s.trim().replace(/\s*\/\s*/g, ' / ');
}

/**
 * Troca o texto do parágrafo: o primeiro run recebe `text` e os demais são
 * esvaziados. Com `keepMinutes`, preserva o separador e o "(X min)" do modelo.
 */
function setRuns(p: string, text: string, keepMinutes: boolean): string {
  let first = true;
  return p.replace(T_RE, (match, open: string, t: string, close: string) => {
    if (keepMinutes && (t.includes('min)') || t.trim() === '')) {
      return match;
    }
    if (first) {
      first = false;
      return `<w:t xml:space="preserve">${esc(text)}${close}`;
    }
    return `${open}${close}`;
  });
}

function cells(row: string): string[] {
  return row.match(CELL_RE) ?? [];
}

function setCell(
  row: string,
  idx: number,
  text: string,
  keepMinutes = false,
): string {
  const cell = cells(row)[idx];
  if (cell === undefined) {
    throw new Error(`S-140: célula ${idx} inexistente`);
  }
  const para = (cell.match(PARA_RE) ?? []).find((p) =>
    new RegExp(T_RE.source).test(p),
  );
  if (!para) {
    if (text === '') return row;
    throw new Error(`S-140: célula ${idx} sem texto para substituir`);
  }
  const newCell = cell.replace(para, setRuns(para, text, keepMinutes));
  return row.replace(cell, newCell);
}

function cellWidth(cell: string): number {
  const m = /<w:tcW w:w="(\d+)"/.exec(cell);
  return m ? Number(m[1]) : 0;
}

function cellSpan(cell: string): number {
  const m = /<w:gridSpan w:val="(\d+)"\/>/.exec(cell);
  return m ? Number(m[1]) : 1;
}

/** Funde as células a..b (inclusive) numa só, mantendo o conteúdo de a. */
function mergeCells(row: string, a: number, b: number): string {
  const cs = cells(row);
  let span = 0;
  let width = 0;
  for (const c of cs.slice(a, b + 1)) {
    span += cellSpan(c);
    width += cellWidth(c);
  }
  let first = cs[a].replace(/<w:tcW w:w="\d+"/, `<w:tcW w:w="${width}"`);
  first = first.includes('<w:gridSpan')
    ? first.replace(
        /<w:gridSpan w:val="\d+"\/>/,
        `<w:gridSpan w:val="${span}"/>`,
      )
    : first.replace(/(<w:tcW [^>]*\/>)/, `$1<w:gridSpan w:val="${span}"/>`);
  const start = row.indexOf(cs[a]);
  const end = row.indexOf(cs[b]) + cs[b].length;
  return row.slice(0, start) + first + row.slice(end);
}

/** Alarga a coluna 0 (horário) tirando da coluna 12 (antiga Sala B). */
function widenTimeColumn(xml: string, delta = TIME_COL_EXTRA): string {
  const gridRe = /<w:tblGrid>[\s\S]*?<\/w:tblGrid>/;
  const grid = gridRe.exec(xml)?.[0];
  if (!grid) return xml;
  const ws = [...grid.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) =>
    Number(m[1]),
  );
  if (ws.length <= 12) return xml;
  ws[0] += delta;
  ws[12] -= delta;
  const newGrid =
    '<w:tblGrid>' +
    ws.map((v) => `<w:gridCol w:w="${v}"/>`).join('') +
    '</w:tblGrid>';
  // Todas as tabelas (uma por página) usam a mesma grade.
  return xml
    .split(grid)
    .join(newGrid)
    .replace(ROW_RE, (row) => {
      let pos = 0;
      let out = row;
      for (const c of cells(row)) {
        const span = cellSpan(c);
        const covers = (col: number) => col >= pos && col < pos + span;
        pos += span;
        const d = (covers(0) ? delta : 0) - (covers(12) ? delta : 0);
        if (d) {
          const fixed = c.replace(
            /<w:tcW w:w="\d+"/,
            `<w:tcW w:w="${cellWidth(c) + d}"`,
          );
          out = out.replace(c, fixed);
        }
      }
      return out;
    });
}

/** Preenche uma linha de parte numerada (ministério ou vida cristã). */
function fillNumberedRow(
  template: string,
  num: number,
  part: S140DocxPart,
  nameCell: number,
  clearCells: number[],
): string {
  let row = setCell(template, 0, ''); // horário
  // Sem minutos conhecidos: só o tema, sem "(X min)".
  row = setCell(row, 1, `${num}. ${part.theme ?? '[Tema]'}`);
  for (const idx of clearCells) row = setCell(row, idx, '');
  if (part.names) row = setCell(row, nameCell, formatNames(part.names));
  return mergeCells(row, 1, 2); // tema ocupa a célula do rótulo
}

export async function fillS140Docx(
  template: Buffer,
  data: S140DocxData,
): Promise<Buffer> {
  const { weeks } = data;
  if (weeks.length < 1 || weeks.length > MAX_WEEKS) {
    throw new Error(`O modelo S-140 comporta de 1 a ${MAX_WEEKS} semanas.`);
  }

  const zip = await JSZip.loadAsync(template);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Modelo S-140 inválido (sem document.xml).');
  const xml = await docFile.async('string');

  const rows = xml.match(ROW_RE) ?? [];
  if (rows.length !== EXPECTED_ROWS) {
    throw new Error(
      `Modelo S-140 inesperado (${rows.length} linhas, esperado ${EXPECTED_ROWS}).`,
    );
  }

  /** Cada linha do modelo vira 0..n linhas na saída. */
  const out: string[][] = rows.map((r) => [r]);
  const spacer = rows[SPACER_TEMPLATE_ROW];
  const tblStart = xml.lastIndexOf('<w:tbl>', xml.indexOf(rows[0]));
  /** <w:tbl> + tblPr + tblGrid, para abrir a tabela de cada nova página. */
  const tableHead = xml.slice(tblStart, xml.indexOf(rows[0]));
  const setRow = (idx: number, fn: (r: string) => string) => {
    out[idx] = [fn(out[idx][0])];
  };
  const dropRow = (idx: number) => {
    out[idx] = [];
  };

  for (let wi = 0; wi < MAX_WEEKS; wi++) {
    const dr = DATE_ROWS[wi];
    const last = dr + O_CANT3;
    if (wi >= weeks.length) {
      // Semana não usada: apaga o bloco inteiro.
      const first = HEADER_ROWS[wi] ?? dr - 1;
      for (let k = first; k <= last; k++) dropRow(k);
      continue;
    }
    const w = weeks[wi];
    const R = (o: number) => dr + o;
    const name = (r: string, idx: number, value: string | null) =>
      value ? setCell(r, idx, formatNames(value)) : r;

    if (wi in HEADER_ROWS) {
      const hr = HEADER_ROWS[wi];
      setRow(hr, (r) => setCell(r, 0, data.congregationName));
      if (wi > 0) {
        // Nova página: fecha a tabela, quebra a página e reabre a tabela.
        out[hr] = [`</w:tbl>${PAGE_BREAK}${tableHead}`, ...out[hr]];
      }
    }

    setRow(R(O_DATA), (r) =>
      name(
        setCell(r, 0, `${w.date} | LEITURA SEMANAL DA BÍBLIA`),
        2,
        w.president,
      ),
    );
    dropRow(R(O_CONSELHEIRO)); // sem Sala B
    for (const o of TIMED_OFFSETS) setRow(R(o), (r) => setCell(r, 0, ''));
    setRow(R(O_CANT1), (r) =>
      name(setCell(r, 1, SONG_LABEL), 3, w.openingPrayer),
    );
    setRow(R(O_CANT2), (r) => setCell(r, 1, SONG_LABEL));

    // Tesouros
    setRow(R(O_TES_HDR), (r) => setCell(r, 1, '')); // tira "Sala B"
    setRow(R(O_P1), (r) => {
      const themed = w.treasures.theme
        ? setCell(r, 1, `1. ${w.treasures.theme}`, true)
        : r;
      return name(themed, 2, w.treasures.names);
    });
    setRow(R(O_JOIAS), (r) => name(r, 2, w.gems));
    setRow(R(O_LEITURA), (r) =>
      name(setCell(setCell(r, 2, ''), 3, ''), 4, w.bibleReading),
    );

    // Ministério (as linhas do modelo são clonadas se houver mais de 4)
    setRow(R(O_MIN_HDR), (r) => setCell(r, 1, ''));
    let num = 4;
    const minTemplate = rows[R(O_MIN)];
    for (let i = 0; i < MIN_ROWS; i++) dropRow(R(O_MIN + i));
    out[R(O_MIN)] = w.ministry.map((p) =>
      fillNumberedRow(minTemplate, num++, p, 4, [2, 3]),
    );

    // Nossa Vida Cristã
    const vcTemplate = rows[R(O_VC)];
    for (let i = 0; i < VC_ROWS; i++) dropRow(R(O_VC + i));
    out[R(O_VC)] = w.christianLife.map((p) =>
      fillNumberedRow(vcTemplate, num++, p, 3, []),
    );
    setRow(R(O_ESTUDO), (r) =>
      name(
        setCell(r, 1, `${num}. Estudo bíblico de congregação`, true),
        3,
        w.study,
      ),
    );
    setRow(R(O_CANT3), (r) =>
      name(setCell(r, 1, SONG_LABEL), 3, w.closingPrayer),
    );

    // Linha em branco entre semanas da mesma página.
    if (wi < weeks.length - 1 && !(wi + 1 in HEADER_ROWS)) {
      out[last] = [...out[last], spacer];
    }
  }

  const start = xml.indexOf(rows[0]);
  const end = xml.indexOf(rows[rows.length - 1]) + rows[rows.length - 1].length;
  const filled = widenTimeColumn(
    xml.slice(0, start) + out.flat().join('') + xml.slice(end),
  );

  zip.file('word/document.xml', filled);
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}
