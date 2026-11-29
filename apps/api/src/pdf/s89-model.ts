import { AssignmentRole, PartTopic } from '@jw/shared';
import { formatMeetingDateShort } from './s140-model';

/**
 * Sala onde a parte do estudante será apresentada (caixas do S-89).
 * A exportação usa sempre o Salão principal.
 */
export enum S89Room {
  MAIN = 'principal',
  B = 'b',
  C = 'c',
}

export type S89Format = 'pdf' | 'png';

export type S89PartInput = {
  id: string;
  partTypeCode: string;
  partTypeLabel: string;
  title: string;
  sortOrder: number;
  topic: string;
  countsAsMinistryPractice: boolean;
  slots: { role: string; participantName: string | null }[];
};

export type S89WeekInput = {
  meetingDate: string;
  parts: S89PartInput[];
};

export type S89Data = {
  name: string;
  assistant: string;
  date: string;
  partNumber: string;
  room: S89Room;
};

// Inputs chegam como string (Prisma ou shared); comparamos com os valores.
const TITULAR: string = AssignmentRole.TITULAR;
const TREASURES: string = PartTopic.TREASURES;
const MINISTRY: string = PartTopic.MINISTRY;

const FIXED_PART_LABELS: Record<string, string> = {
  LEITURA_BIBLIA: 'Leitura da Bíblia',
};

/** Partes de estudante (Leitura da Bíblia e Faça Seu Melhor no Ministério). */
export function isS89EligiblePart(part: {
  countsAsMinistryPractice: boolean;
  slots: { role: string }[];
}): boolean {
  return (
    part.countsAsMinistryPractice && part.slots.some((s) => s.role === TITULAR)
  );
}

/**
 * Mesmo critério de numeração do S-140: Tesouros começam em 1 e o
 * Ministério continua a contagem (ordem por sortOrder).
 */
export function s89PartNumber(
  parts: S89PartInput[],
  partId: string,
): number | null {
  const sorted = [...parts].sort((a, b) => a.sortOrder - b.sortOrder);
  const numbered = [
    ...sorted.filter((p) => p.topic === TREASURES),
    ...sorted.filter((p) => p.topic === MINISTRY),
  ];
  const index = numbered.findIndex((p) => p.id === partId);
  return index >= 0 ? index + 1 : null;
}

function slotName(part: S89PartInput, role: string): string {
  return part.slots.find((s) => s.role === role)?.participantName?.trim() ?? '';
}

export function buildS89Data(
  week: S89WeekInput,
  partId: string,
  room: S89Room = S89Room.MAIN,
): S89Data | null {
  const part = week.parts.find((p) => p.id === partId);
  if (!part || !isS89EligiblePart(part)) {
    return null;
  }
  const number = s89PartNumber(week.parts, partId);
  const label = FIXED_PART_LABELS[part.partTypeCode] ?? part.partTypeLabel;

  return {
    name: slotName(part, TITULAR),
    assistant: slotName(part, AssignmentRole.AJUDANTE),
    date: formatMeetingDateShort(week.meetingDate),
    partNumber: number !== null ? `${number}. ${label}` : label,
    room,
  };
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function s89Filename(
  meetingDate: string,
  data: S89Data,
  format: S89Format,
): string {
  const who = slugify(data.name) || 'em-aberto';
  return `S-89-${meetingDate}-${who}.${format}`;
}
