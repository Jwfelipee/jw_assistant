import { AssignmentRole, PartTopic, parseDateOnly } from '@jw/shared';
import { isStudyPartType } from '../schedule/assign-rules';
import type { S140DocxData, S140DocxPart, S140DocxWeek } from './s140-docx';

/** Formatos mínimos da programação consumidos pelo S-140. */
export type S140SlotInput = {
  role: string;
  participantName: string | null;
};

export type S140PartInput = {
  partTypeCode: string;
  partTypeLabel: string;
  title: string;
  sortOrder: number;
  /** Valor de PartTopic (enum do Prisma ou do shared). */
  topic: string;
  slots: S140SlotInput[];
};

export type S140WeekInput = {
  meetingDate: string;
  weekStartDate: string;
  parts: S140PartInput[];
};

export type S140MonthInput = {
  yearMonth: string;
  weeks: S140WeekInput[];
};

// Inputs chegam como string; comparamos com os valores dos enums.
const TITULAR: string = AssignmentRole.TITULAR;
const AJUDANTE: string = AssignmentRole.AJUDANTE;
const DIRIGENTE: string = AssignmentRole.DIRIGENTE;
const LEITOR: string = AssignmentRole.LEITOR;
const MINISTRY: string = PartTopic.MINISTRY;
const CHRISTIAN_LIFE: string = PartTopic.CHRISTIAN_LIFE;

export function formatMeetingDateShort(isoDate: string): string {
  const date = parseDateOnly(isoDate);
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function findName(slots: S140SlotInput[], role: string): string | null {
  return slots.find((s) => s.role === role)?.participantName?.trim() || null;
}

/** Tema da parte 1 quando não foi digitado. */
export const TREASURES_DEFAULT_THEME = 'Tesouros da Palavra de Deus';

/** Nome do marcador do modelo quando a vaga está em aberto. */
const NAME_MARKER = '[Nome]';

/** Titular, ou "Titular/Ajudante" quando a parte tem ajudante. */
export function formatAssignees(slots: S140SlotInput[]): string | null {
  const titular = findName(slots, TITULAR);
  if (!slots.some((s) => s.role === AJUDANTE)) return titular;
  const ajudante = findName(slots, AJUDANTE);
  if (!titular && !ajudante) return null;
  return `${titular ?? NAME_MARKER}/${ajudante ?? NAME_MARKER}`;
}

function formatStudyPair(slots: S140SlotInput[]): string | null {
  const dirigente = findName(slots, DIRIGENTE);
  const leitor = findName(slots, LEITOR);
  if (!dirigente && !leitor) return null;
  return `${dirigente ?? NAME_MARKER}/${leitor ?? NAME_MARKER}`;
}

function byCode(parts: S140PartInput[], code: string) {
  return parts.find((p) => p.partTypeCode === code);
}

function titularOf(parts: S140PartInput[], code: string): string | null {
  const part = byCode(parts, code);
  return part ? formatAssignees(part.slots) : null;
}

/** Tema digitado na parte; sem tema, usa o nome do tipo de parte. */
function partTheme(part: S140PartInput): string {
  return part.title?.trim() || part.partTypeLabel;
}

function toPart(part: S140PartInput): S140DocxPart {
  return { theme: partTheme(part), names: formatAssignees(part.slots) };
}

export function buildS140Week(week: S140WeekInput): S140DocxWeek {
  const parts = [...week.parts].sort((a, b) => a.sortOrder - b.sortOrder);
  const treasures = byCode(parts, 'TESOUROS');
  const treasuresTitle = treasures?.title?.trim();
  const study = parts.find((p) => isStudyPartType(p.partTypeCode));

  return {
    date: formatMeetingDateShort(week.meetingDate),
    president: titularOf(parts, 'PRESIDENTE'),
    openingPrayer: titularOf(parts, 'ORACAO_INICIAL'),
    closingPrayer: titularOf(parts, 'ORACAO_FINAL'),
    treasures: {
      // Usa o tema digitado; sem tema, o nome da seção.
      theme:
        treasuresTitle && treasuresTitle !== treasures?.partTypeLabel
          ? treasuresTitle
          : TREASURES_DEFAULT_THEME,
      names: treasures ? formatAssignees(treasures.slots) : null,
    },
    gems: titularOf(parts, 'JOIAS'),
    bibleReading: titularOf(parts, 'LEITURA_BIBLIA'),
    ministry: parts.filter((p) => p.topic === MINISTRY).map(toPart),
    christianLife: parts
      .filter(
        (p) => p.topic === CHRISTIAN_LIFE && !isStudyPartType(p.partTypeCode),
      )
      .map(toPart),
    study: study ? formatStudyPair(study.slots) : null,
  };
}

export function buildS140DocxData(
  month: S140MonthInput,
  congregationName: string,
): S140DocxData {
  const weeks = [...month.weeks].sort(
    (a, b) =>
      a.meetingDate.localeCompare(b.meetingDate) ||
      a.weekStartDate.localeCompare(b.weekStartDate),
  );
  return {
    congregationName: congregationName.trim() || 'Congregação',
    weeks: weeks.map(buildS140Week),
  };
}

export function s140Filename(yearMonth: string, ext: 'pdf' | 'docx'): string {
  return `S-140-${yearMonth}.${ext}`;
}
