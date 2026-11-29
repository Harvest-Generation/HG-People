import { z } from 'zod';

export const recurrenceFrequencies = ['daily', 'weekly', 'monthly', 'annual'] as const;
export const recurrenceSchema = z.object({
  frequency: z.enum(recurrenceFrequencies),
  interval: z.number().int().min(1).max(52),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  lastStart: z.iso.date().nullable(),
}).refine(rule => rule.frequency !== 'weekly' || rule.weekdays.length > 0, {
  message: 'Select at least one weekday.',
  path: ['weekdays'],
});

export type EventRecurrence = z.infer<typeof recurrenceSchema>;

const dayMs = 86_400_000;
const kualaLumpurOffsetMs = 8 * 60 * 60 * 1000;

export function eventLocalDate(instant: number) {
  return new Date(instant + kualaLumpurOffsetMs).toISOString().slice(0, 10);
}

export function recurrenceHorizon(firstDay: string) {
  const nextYear = new Date(firstDay + 'T00:00:00Z');
  const month = nextYear.getUTCMonth();
  nextYear.setUTCFullYear(nextYear.getUTCFullYear() + 1);
  if (nextYear.getUTCMonth() !== month) nextYear.setUTCDate(0);
  return nextYear.toISOString().slice(0, 10);
}

export function expandEventSchedule(startAt: string, endAt: string | null, rule: EventRecurrence) {
  const starts = Date.parse(startAt);
  const ends = endAt === null ? null : Date.parse(endAt);
  if (!Number.isFinite(starts) || (ends !== null && (!Number.isFinite(ends) || ends <= starts))) {
    throw new Error('Enter a valid event start and end time.');
  }

  const firstDay = eventLocalDate(starts);
  const horizon = recurrenceHorizon(firstDay);
  if (rule.lastStart && (rule.lastStart < firstDay || rule.lastStart > horizon)) {
    throw new Error('The last occurrence must be within 12 months of the start date.');
  }

  const first = new Date(firstDay + 'T00:00:00Z');
  const lastDay = Date.parse((rule.lastStart ?? horizon) + 'T00:00:00Z');
  const firstWeekday = (first.getUTCDay() + 6) % 7;
  const occurrences = [];

  for (let day = first.getTime(); day <= lastDay; day += dayMs) {
    const date = new Date(day);
    const elapsed = (day - first.getTime()) / dayMs;
    const years = date.getUTCFullYear() - first.getUTCFullYear();
    const months = 12 * years + date.getUTCMonth() - first.getUTCMonth();
    const sameDate = date.getUTCDate() === first.getUTCDate();
    const matches = {
      daily: elapsed % rule.interval === 0,
      weekly: Math.floor((elapsed + firstWeekday) / 7) % rule.interval === 0 && rule.weekdays.includes(date.getUTCDay()),
      monthly: months % rule.interval === 0 && sameDate,
      annual: years % rule.interval === 0 && sameDate && date.getUTCMonth() === first.getUTCMonth(),
    }[rule.frequency];

    if (elapsed === 0 || matches) {
      occurrences.push({
        start_at: new Date(starts + elapsed * dayMs).toISOString(),
        end_at: ends === null ? null : new Date(ends + elapsed * dayMs).toISOString(),
      });
    }
  }

  if (occurrences.length < 2) throw new Error('Choose a repeat schedule with at least two dates.');
  return occurrences;
}
