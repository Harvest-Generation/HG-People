// <!-- AGENT: BACKEND -->
// Calendar dates ("today", "this month", due dates) are the church's, not the server's (UTC).
export const CHURCH_TIME_ZONE = 'Asia/Kuala_Lumpur';
const CHURCH_UTC_OFFSET = '+08:00'; // Malaysia has no daylight saving time.

/** The church's calendar date, as YYYY-MM-DD. */
export function churchToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CHURCH_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The church's date `days` from today, as YYYY-MM-DD (for DATE columns such as due_date). */
export function churchDatePlusDays(days: number, now: Date = new Date()): string {
  const date = new Date(`${churchToday(now)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The instant the church's current month began, as an ISO timestamp. */
export function churchMonthStart(now: Date = new Date()): string {
  return new Date(`${churchToday(now).slice(0, 8)}01T00:00:00${CHURCH_UTC_OFFSET}`).toISOString();
}
