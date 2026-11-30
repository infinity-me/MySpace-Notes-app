const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export function toDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function formatReadableDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24 && toDateISO(date) === toDateISO(now)) {
    return `${diffHours}h ago`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (toDateISO(date) === toDateISO(yesterday)) {
    return 'Yesterday';
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`;
  }
  return `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

export function formatFullDateISO(iso: string): string {
  const d = parseDateISO(iso);
  return `${DAYS_FULL[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function formatMonthYear(year: number, monthIndex: number): string {
  return `${MONTHS[monthIndex]} ${year}`;
}

export function getGreeting(hour = new Date().getHours()): string {
  if (hour < 5) return 'Quiet night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 21) return 'Good evening';
  return 'Winding down';
}

export function getOrderedWeekdays(weekStart: 0 | 1 | 6): string[] {
  const out: string[] = [];
  for (let i = 0; i < 7; i++) {
    out.push(DAYS_SHORT[(weekStart + i) % 7]);
  }
  return out;
}

export interface MonthCell {
  dateISO: string;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export function buildMonthGrid(
  year: number,
  monthIndex: number,
  weekStart: 0 | 1 | 6,
): MonthCell[] {
  const todayISO = toDateISO(new Date());
  const firstOfMonth = new Date(year, monthIndex, 1);
  const firstWeekday = firstOfMonth.getDay();
  const offset = (firstWeekday - weekStart + 7) % 7;
  const start = new Date(year, monthIndex, 1 - offset);
  const cells: MonthCell[] = [];
  for (let i = 0; i < 42; i++) {
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = toDateISO(cur);
    cells.push({
      dateISO: iso,
      day: cur.getDate(),
      inCurrentMonth: cur.getMonth() === monthIndex,
      isToday: iso === todayISO,
    });
  }
  return cells;
}

export function getWeekDates(anchorISO: string, weekStart: 0 | 1 | 6): string[] {
  const d = parseDateISO(anchorISO);
  const offset = (d.getDay() - weekStart + 7) % 7;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
  const res: string[] = [];
  for (let i = 0; i < 7; i++) {
    res.push(toDateISO(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
  }
  return res;
}

export function formatDurationMs(ms = 0): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
