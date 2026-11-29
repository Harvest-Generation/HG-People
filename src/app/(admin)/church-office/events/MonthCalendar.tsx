// <!-- AGENT: FRONTEND -->
import Link from 'next/link';
import { cn } from '@/lib/utils';

export type CalendarEvent = {
  id: string;
  editHref: string;
  name: string;
  location: string | null;
  start_at: string;
  end_at: string | null;
};

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayMs = 86_400_000;
const timeZone = 'Asia/Kuala_Lumpur';
const dateLabel = new Intl.DateTimeFormat('en-MY', { dateStyle: 'full', timeZone });
const timeLabel = new Intl.DateTimeFormat('en-MY', { hour: 'numeric', minute: '2-digit', timeZone });

export function MonthCalendar({ month, today, events }: {
  month: string;
  today: string;
  events: CalendarEvent[];
}) {
  const firstDay = new Date(month + '-01T00:00:00Z');
  const leadingDays = (firstDay.getUTCDay() + 6) % 7;
  const nextMonth = new Date(firstDay);
  nextMonth.setUTCMonth(firstDay.getUTCMonth() + 1);
  const daysInMonth = (nextMonth.getTime() - firstDay.getTime()) / dayMs;
  const firstCell = firstDay.getTime() - leadingDays * dayMs;
  const weekCount = Math.ceil((leadingDays + daysInMonth) / 7);
  const timedEvents = events.map((event) => {
    const start = Date.parse(event.start_at);
    const end = event.end_at ? Date.parse(event.end_at) : start;
    return { event, start, end };
  });

  return (
    <div role="region" aria-label="Monthly event calendar" tabIndex={0}
      className="overflow-x-auto rounded-b-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary">
      <table className="w-full min-w-[46rem] table-fixed border-collapse text-left text-sm">
        <caption className="sr-only">Events by date in Kuala Lumpur time</caption>
        <thead className="bg-muted text-muted-foreground">
          <tr>
            {weekdays.map((day) => (
              <th key={day} scope="col" abbr={day} className="border-y px-3 py-2.5 font-semibold">
                {day.slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: weekCount }, (_, week) => (
            <tr key={week}>
              {weekdays.map((weekday, column) => {
                const date = new Date(firstCell + (week * 7 + column) * dayMs);
                const day = date.toISOString().slice(0, 10);
                const inMonth = day.startsWith(month + '-');
                const isToday = day === today;
                const start = Date.parse(day + 'T00:00:00+08:00');
                const end = start + dayMs;
                const items = inMonth ? timedEvents.filter(({ start: eventStart, end: eventEnd }) =>
                  eventStart < end && (eventStart >= start || eventEnd > start)
                ) : [];

                return (
                  <td key={weekday} className={cn('h-24 border-b border-r p-2 align-top last:border-r',
                    !inMonth && 'bg-muted/60 text-muted-foreground')}>
                    <time dateTime={day} aria-label={dateLabel.format(date)} aria-current={isToday ? 'date' : undefined}
                      className={cn('inline-flex size-7 items-center justify-center rounded-full text-xs font-semibold',
                        isToday && 'bg-primary text-primary-foreground')}>
                      {date.getUTCDate()}
                    </time>
                    {items.length > 0 && (
                      <ul className="mt-1 space-y-1" aria-label={'Events on ' + dateLabel.format(date)}>
                        {items.map(({ event, start: eventStart, end: eventEnd }) => (
                          <li key={event.id}>
                            <Link href={event.editHref} className="block rounded-md border border-primary/15 bg-accent px-2 py-1.5 [overflow-wrap:anywhere] hover:border-primary/50 hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary">
                              <p className="text-xs font-semibold leading-snug text-foreground">{event.name}</p>
                              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                                {eventStart < start ? 'Continues' : timeLabel.format(eventStart)}
                                {eventEnd > eventStart && eventEnd <= end && eventStart >= start && (
                                  <> – {timeLabel.format(eventEnd)}</>
                                )}
                              </p>
                              {event.location && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{event.location}</p>}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
