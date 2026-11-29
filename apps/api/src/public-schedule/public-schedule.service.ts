import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AssignmentRole,
  PartTopic,
  prisma,
  type AssignmentSlot,
  type PartType,
  type WeekPart,
} from '@jw/database';
import {
  AssignmentRole as SharedAssignmentRole,
  PartTopic as SharedPartTopic,
  addIsoWeeks,
  addMonths,
  currentYearMonth,
  formatDateOnly,
  formatYearMonth,
  isoWeekBoundsForDate,
  toUtcDateOnly,
} from '@jw/shared';
import { ScheduleService } from '../schedule/schedule.service';
import { SettingsService } from '../settings/settings.service';
import type {
  PublicPartView,
  PublicScheduleScope,
  PublicScheduleView,
  PublicSlotView,
  PublicWeekView,
} from './public-schedule.types';

const SCOPE_TITLES: Record<PublicScheduleScope, string> = {
  'current-week': 'Esta semana',
  'next-week': 'Próxima semana',
  'current-month': 'Este mês',
  'next-month': 'Próximo mês',
};

const LINK_FLAG_BY_SCOPE: Record<
  PublicScheduleScope,
  keyof Pick<
    Awaited<ReturnType<SettingsService['get']>>,
    | 'publicLinkCurrentWeekEnabled'
    | 'publicLinkNextWeekEnabled'
    | 'publicLinkCurrentMonthEnabled'
    | 'publicLinkNextMonthEnabled'
  >
> = {
  'current-week': 'publicLinkCurrentWeekEnabled',
  'next-week': 'publicLinkNextWeekEnabled',
  'current-month': 'publicLinkCurrentMonthEnabled',
  'next-month': 'publicLinkNextMonthEnabled',
};

const MONTH_SCOPE_BY_SLUG: Record<string, PublicScheduleScope> = {
  'este-mes': 'current-month',
  'proximo-mes': 'next-month',
};

const ROLE_LABELS: Record<SharedAssignmentRole, string> = {
  [SharedAssignmentRole.TITULAR]: 'Titular',
  [SharedAssignmentRole.AJUDANTE]: 'Ajudante',
  [SharedAssignmentRole.DIRIGENTE]: 'Dirigente',
  [SharedAssignmentRole.LEITOR]: 'Leitor',
};

const TOPIC_LABELS: Record<SharedPartTopic, string> = {
  [SharedPartTopic.OUT_OF_TOPIC]: 'Abertura e encerramento',
  [SharedPartTopic.TREASURES]: 'Tesouros da Palavra de Deus',
  [SharedPartTopic.MINISTRY]: 'Faça seu melhor no ministério',
  [SharedPartTopic.CHRISTIAN_LIFE]: 'Nossa vida cristã',
};

type WeekWithParts = {
  weekStartDate: Date;
  meetingDate: Date;
  parts: Array<
    WeekPart & {
      partType: PartType;
      slots: Array<
        AssignmentSlot & {
          participant?: { name: string } | null;
        }
      >;
    }
  >;
};

@Injectable()
export class PublicScheduleService {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly scheduleService: ScheduleService,
  ) {}

  async getCurrentWeek(now: Date = new Date()): Promise<PublicScheduleView> {
    const settings = await this.assertLinkEnabled('current-week');
    const bounds = isoWeekBoundsForDate(now);
    const weeks = await this.findWeeksInBounds(bounds);
    return this.buildView(settings.congregationName, 'current-week', weeks);
  }

  async getNextWeek(now: Date = new Date()): Promise<PublicScheduleView> {
    const settings = await this.assertLinkEnabled('next-week');
    const bounds = addIsoWeeks(isoWeekBoundsForDate(now), 1);
    const weeks = await this.findWeeksInBounds(bounds);
    return this.buildView(settings.congregationName, 'next-week', weeks);
  }

  async getCurrentMonth(now: Date = new Date()): Promise<PublicScheduleView> {
    const settings = await this.assertLinkEnabled('current-month');
    const ym = currentYearMonth(now);
    const yearMonth = formatYearMonth(ym.year, ym.month);
    const month = await this.scheduleService.getMonth(yearMonth);
    return this.buildMonthView(
      settings.congregationName,
      'current-month',
      yearMonth,
      month.weeks,
    );
  }

  async getNextMonth(now: Date = new Date()): Promise<PublicScheduleView> {
    const settings = await this.assertLinkEnabled('next-month');
    const ym = addMonths(currentYearMonth(now), 1);
    const yearMonth = formatYearMonth(ym.year, ym.month);
    const month = await this.scheduleService.getMonth(yearMonth);
    return this.buildMonthView(
      settings.congregationName,
      'next-month',
      yearMonth,
      month.weeks,
    );
  }

  /**
   * Mês (AAAA-MM) de um link público mensal, se o link estiver ativo.
   * Só "este-mes" e "proximo-mes" exportam o S-140.
   */
  async monthForSlug(slug: string, now: Date = new Date()): Promise<string> {
    const scope = MONTH_SCOPE_BY_SLUG[slug];
    if (!scope) {
      throw new NotFoundException('Link não encontrado.');
    }
    await this.assertLinkEnabled(scope);
    const current = currentYearMonth(now);
    const ym = scope === 'current-month' ? current : addMonths(current, 1);
    return formatYearMonth(ym.year, ym.month);
  }

  /**
   * Garante que a parte pertence a uma semana visível em algum link público
   * ativo (esta/próxima semana, este/próximo mês). Caso contrário, 404.
   */
  async assertPartIsPublic(partId: string, now: Date = new Date()) {
    const [part, settings] = await Promise.all([
      prisma.weekPart.findUnique({
        where: { id: partId },
        select: {
          week: {
            select: {
              meetingDate: true,
              month: { select: { year: true, month: true } },
            },
          },
        },
      }),
      this.settingsService.get(),
    ]);
    if (!part) {
      throw new NotFoundException('Parte não encontrada.');
    }

    const meeting = toUtcDateOnly(part.week.meetingDate).getTime();
    const inBounds = (bounds: { start: Date; end: Date }) =>
      meeting >= toUtcDateOnly(bounds.start).getTime() &&
      meeting <= toUtcDateOnly(bounds.end).getTime();
    const weekBounds = isoWeekBoundsForDate(now);
    const current = currentYearMonth(now);
    const next = addMonths(current, 1);
    const sameMonth = (ym: { year: number; month: number }) =>
      part.week.month.year === ym.year && part.week.month.month === ym.month;

    const visible =
      (settings.publicLinkCurrentWeekEnabled && inBounds(weekBounds)) ||
      (settings.publicLinkNextWeekEnabled &&
        inBounds(addIsoWeeks(weekBounds, 1))) ||
      (settings.publicLinkCurrentMonthEnabled && sameMonth(current)) ||
      (settings.publicLinkNextMonthEnabled && sameMonth(next));

    if (!visible) {
      throw new NotFoundException('Parte não encontrada.');
    }
  }

  private async assertLinkEnabled(scope: PublicScheduleScope) {
    const settings = await this.settingsService.get();
    const flag = LINK_FLAG_BY_SCOPE[scope];
    if (!settings[flag]) {
      throw new NotFoundException('Este link está desativado.');
    }
    return settings;
  }

  private async findWeeksInBounds(bounds: {
    start: Date;
    end: Date;
  }): Promise<WeekWithParts[]> {
    return prisma.week.findMany({
      where: {
        meetingDate: {
          gte: toUtcDateOnly(bounds.start),
          lte: toUtcDateOnly(bounds.end),
        },
      },
      include: {
        parts: {
          orderBy: { sortOrder: 'asc' },
          include: {
            partType: true,
            slots: {
              include: { participant: true },
              orderBy: { role: 'asc' },
            },
          },
        },
      },
      orderBy: { meetingDate: 'asc' },
    });
  }

  private buildView(
    congregationName: string,
    scope: PublicScheduleScope,
    weeks: WeekWithParts[],
  ): PublicScheduleView {
    return {
      congregationName,
      scope,
      title: SCOPE_TITLES[scope],
      weeks: weeks.map((week) => this.toPublicWeekView(week)),
    };
  }

  private buildMonthView(
    congregationName: string,
    scope: PublicScheduleScope,
    yearMonth: string,
    weeks: Array<{
      weekStartDate: string;
      meetingDate: string;
      parts: Array<{
        id: string;
        countsAsMinistryPractice: boolean;
        partTypeLabel: string;
        title: string;
        topic: PartTopic;
        sortOrder: number;
        slots: Array<{
          role: AssignmentRole;
          participantName: string | null;
          participantPhone?: string | null;
          participantId?: string | null;
          id?: string;
        }>;
      }>;
    }>,
  ): PublicScheduleView {
    return {
      congregationName,
      scope,
      title: SCOPE_TITLES[scope],
      yearMonth,
      weeks: weeks.map((week) => ({
        meetingDate: week.meetingDate,
        weekStartDate: week.weekStartDate,
        parts: week.parts
          .slice()
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((part) => this.toPublicPartView(part)),
      })),
    };
  }

  toPublicWeekView(week: WeekWithParts): PublicWeekView {
    return {
      meetingDate: formatDateOnly(week.meetingDate),
      weekStartDate: formatDateOnly(week.weekStartDate),
      parts: week.parts.map((part) => this.toPublicPartView(part)),
    };
  }

  private toPublicPartView(
    part:
      | WeekWithParts['parts'][number]
      | {
          id: string;
          countsAsMinistryPractice: boolean;
          partTypeLabel: string;
          title: string;
          topic: PartTopic;
          slots: Array<{
            role: AssignmentRole;
            participantName: string | null;
            participantId?: string | null;
            participant?: { name: string } | null;
          }>;
        },
  ): PublicPartView {
    const partTypeLabel =
      'partType' in part ? part.partType.label : part.partTypeLabel;
    const countsAsMinistryPractice =
      'partType' in part
        ? part.partType.countsAsMinistryPractice
        : part.countsAsMinistryPractice;
    const titularAssigned = part.slots.some(
      (slot) =>
        slot.role === AssignmentRole.TITULAR && Boolean(slot.participantId),
    );

    const slots = part.slots.map((slot) => this.toPublicSlotView(slot));

    const topic = part.topic as SharedPartTopic;

    return {
      id: part.id,
      s89Available: Boolean(countsAsMinistryPractice) && titularAssigned,
      partTypeLabel,
      title: part.title,
      topic,
      topicLabel: TOPIC_LABELS[topic],
      slots,
    };
  }

  private toPublicSlotView(
    slot:
      | (AssignmentSlot & { participant?: { name: string } | null })
      | {
          role: AssignmentRole;
          participantName: string | null;
          participantPhone?: string | null;
          participantId?: string | null;
          id?: string;
        },
  ): PublicSlotView {
    const participantName =
      'participantName' in slot
        ? slot.participantName
        : (slot.participant?.name ?? null);

    const role = slot.role as SharedAssignmentRole;

    return {
      role,
      roleLabel: ROLE_LABELS[role],
      participantName,
    };
  }
}
