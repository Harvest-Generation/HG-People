'use client';

import { Input } from '@/components/ui/input';
import { recurrenceFrequencies, type EventRecurrence } from '@/lib/events/recurrence';

const repeatLabels = {
  daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', annual: 'Annually',
};
const intervalUnits = {
  daily: 'days', weekly: 'weeks', monthly: 'months', annual: 'years',
};
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const eventSelectClass =
  'min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-primary';

export function EventRecurrenceFields({ rule, existingRule, start, onChange, error }: {
  rule?: EventRecurrence | null;
  existingRule?: EventRecurrence | null;
  start: string;
  onChange: (rule: EventRecurrence | null) => void;
  error?: string;
}) {
  if (existingRule) {
    return (
      <div>
        <p className="text-sm font-medium">Repeating event · {repeatLabels[existingRule.frequency]}</p>
        <p className="mt-1 text-sm text-muted-foreground">Changes on this page apply to this date. Registration is separate for each occurrence.</p>
      </div>
    );
  }

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-medium">Repeat event</legend>
      <label className="block max-w-xs">
        <span className="sr-only">Repeat frequency</span>
        <select className={eventSelectClass} value={rule?.frequency ?? 'none'} onChange={(event) => {
          const frequency = event.target.value as EventRecurrence['frequency'] | 'none';
          if (frequency === 'none') {
            onChange(null);
            return;
          }
          const startDay = start ? new Date(start.slice(0, 10) + 'T00:00:00Z').getUTCDay() : null;
          onChange({
            interval: rule?.interval ?? 1,
            weekdays: rule?.weekdays.length ? rule.weekdays : startDay === null ? [] : [startDay],
            lastStart: rule?.lastStart ?? null,
            frequency,
          });
        }}>
          <option value="none">Does not repeat</option>
          {recurrenceFrequencies.map((frequency) => (
            <option key={frequency} value={frequency}>{repeatLabels[frequency]}</option>
          ))}
        </select>
      </label>
      {rule && (
        <>
          <div className="grid gap-3 sm:max-w-xl sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span>Repeat every ({intervalUnits[rule.frequency]})</span>
              <Input aria-label="Repeat interval" type="number" min={1} max={52} value={Number.isFinite(rule.interval) ? rule.interval : ''}
                onChange={(event) => onChange({ ...rule, interval: event.target.valueAsNumber })} />
            </label>
            <label className="space-y-1 text-sm">
              <span>Last occurrence date (optional)</span>
              <Input type="date" min={start.slice(0, 10) || undefined} value={rule.lastStart ?? ''}
                onChange={(event) => onChange({ ...rule, lastStart: event.target.value || null })} />
            </label>
          </div>
          {rule.frequency === 'weekly' && (
            <fieldset>
              <legend className="text-sm font-medium">Repeat on</legend>
              <div className="flex flex-wrap gap-2">
                {weekdays.map((day, index) => {
                  const value = (index + 1) % 7;
                  const checked = rule.weekdays.includes(value);
                  return (
                    <label key={day} className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm">
                      <input type="checkbox" checked={checked} onChange={(event) => onChange({
                        ...rule,
                        weekdays: event.target.checked ? [...rule.weekdays, value] : rule.weekdays.filter((weekday) => weekday !== value),
                      })} />{day}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <p className="text-sm text-muted-foreground">
            The first date is included. Leave the last date blank to create up to 12 months of occurrences. Each date has its own registration page.
          </p>
        </>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </fieldset>
  );
}
