import type { AssignmentRole, PartTopic } from '@jw/shared';

export type PublicScheduleScope =
  'current-week' | 'next-week' | 'current-month' | 'next-month';

export type PublicSlotView = {
  role: AssignmentRole;
  roleLabel: string;
  participantName: string | null;
};

export type PublicPartView = {
  id: string;
  /** Parte de estudante com titular designado: pode exportar o S-89. */
  s89Available: boolean;
  partTypeLabel: string;
  title: string;
  topic: PartTopic;
  topicLabel: string;
  slots: PublicSlotView[];
};

export type PublicWeekView = {
  meetingDate: string;
  weekStartDate: string;
  parts: PublicPartView[];
};

export type PublicScheduleView = {
  congregationName: string;
  scope: PublicScheduleScope;
  title: string;
  yearMonth?: string;
  weeks: PublicWeekView[];
};
