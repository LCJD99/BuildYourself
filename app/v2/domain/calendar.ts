/** Pure user-timezone calendar and Monday-anchored week calculations for v0.2. */

export type CalendarCell = {
  date: string;
  day: number;
  inMonth: boolean;
};

const FALLBACK_TIME_ZONE = 'Asia/Shanghai';

/** Resolve the user's IANA time zone, falling back to Asia/Shanghai. */
export function resolveUserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_TIME_ZONE;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

/** Format an instant as YYYY-MM-DD in the specified IANA time zone. */
export function todayInTimeZone(timeZone: string = resolveUserTimeZone(), now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = parts.find(part => part.type === 'year')?.value;
    const month = parts.find(part => part.type === 'month')?.value;
    const day = parts.find(part => part.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fall through to UTC date if an invalid timeZone is passed.
  }
  return now.toISOString().slice(0, 10);
}

/** Add whole calendar days to a YYYY-MM-DD string using calendar arithmetic. */
export function addCalendarDays(dateString: string, deltaDays: number): string {
  const [year, month, day] = dateString.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return utc.toISOString().slice(0, 10);
}

/** Compute the Monday YYYY-MM-DD weekStart containing `dateString`. */
export function weekStartForDate(dateString: string): string {
  const [year, month, day] = dateString.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const weekdayFromMonday = (utc.getUTCDay() + 6) % 7;
  return addCalendarDays(dateString, -weekdayFromMonday);
}

/** Shift a Monday weekStart by `deltaWeeks` weeks. */
export function shiftWeekStart(weekStart: string, deltaWeeks: number): string {
  return addCalendarDays(weekStart, deltaWeeks * 7);
}

/** Extract YYYY-MM from a YYYY-MM-DD date string. */
export function monthOfDate(dateString: string): string {
  return dateString.slice(0, 7);
}

/** Shift a YYYY-MM month string by `deltaMonths` months. */
export function shiftMonth(monthString: string, deltaMonths: number): string {
  const [year, month] = monthString.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return utc.toISOString().slice(0, 7);
}

/** Check whether `value` is a valid YYYY-MM-DD calendar date. */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === value;
}

/** Check whether `value` is a valid YYYY-MM-DD Monday. */
export function isMondayDateString(value: unknown): value is string {
  if (!isValidDateString(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 1;
}

/** Check whether `value` is a valid YYYY-MM month string. */
export function isValidMonthString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

/** Build a Monday-first 6x7 calendar grid for a YYYY-MM month. */
export function buildMonthGrid(monthString: string): CalendarCell[][] {
  const [year, month] = monthString.split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const firstWeekday = (firstDay.getUTCDay() + 6) % 7;

  return Array.from({ length: 6 }, (_, weekIndex) =>
    Array.from({ length: 7 }, (_, weekdayIndex) => {
      const offset = weekIndex * 7 + weekdayIndex - firstWeekday;
      const cellUtc = new Date(Date.UTC(year, month - 1, 1 + offset));
      const date = cellUtc.toISOString().slice(0, 10);
      return {
        date,
        day: cellUtc.getUTCDate(),
        inMonth: date.slice(0, 7) === monthString,
      };
    }),
  );
}

/** Format YYYY-MM as `2026 年 11 月`. */
export function formatMonthCn(monthString: string): string {
  const [year, month] = monthString.split('-').map(Number);
  return `${year} 年 ${month} 月`;
}

/** Format YYYY-MM-DD as `11 月 30 日 · 周一`. */
export function formatDateCn(dateString: string): string {
  const [year, month, day] = dateString.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${month} 月 ${day} 日 · ${weekdays[utc.getUTCDay()]}`;
}

/** Format a Monday weekStart into `11/30 — 12/06`. */
export function formatWeekRangeCn(weekStart: string): string {
  const weekEnd = addCalendarDays(weekStart, 6);
  const formatShort = (value: string) => `${value.slice(5, 7)}/${value.slice(8, 10)}`;
  return `${formatShort(weekStart)} — ${formatShort(weekEnd)}`;
}

/** Format an ISO-8601 timestamp into concise zh-CN local date/time. */
export function formatDateTimeCn(isoString: string, timeZone: string = resolveUserTimeZone()): string {
  const parsed = new Date(isoString);
  if (!Number.isFinite(parsed.getTime())) return isoString;
  return parsed.toLocaleString('zh-CN', {
    timeZone,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
