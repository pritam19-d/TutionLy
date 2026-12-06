/** Local-calendar date helpers working on 'YYYY-MM-DD' strings (no time-zone drift). */
const pad = (n: number) => String(n).padStart(2, '0');

export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => toISO(new Date());

export function parseISO(s: string): { y: number; m: number; d: number } {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

export const isValidISO = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const { y, m, d } = parseISO(s);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

export const daysInMonth = (y: number, m1: number) => new Date(y, m1, 0).getDate();

export function addDays(iso: string, n: number): string {
  const { y, m, d } = parseISO(iso);
  return toISO(new Date(y, m - 1, d + n));
}

/**
 * Mirror of the native BillingMath.cycleStart (Kotlin): the clamping policy.
 * Cycle i starts on the joining day, i months later, clamped to the month's last day.
 */
export function cycleStart(joining: string, i: number): string {
  const { y, m, d } = parseISO(joining);
  const total = y * 12 + (m - 1) + i;
  const yy = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(d, daysInMonth(yy, mm)))}`;
}
export const cycleEnd = (joining: string, i: number) => addDays(cycleStart(joining, i + 1), -1);

/** First anniversary date strictly after `after` that is >= resumeFrom. */
export function nextBillingDate(joining: string, resumeFrom: string, after: string = todayISO()): string {
  for (let i = 0; i < 2400; i++) {
    const s = cycleStart(joining, i);
    if (s > after && s >= resumeFrom) return s;
  }
  return after;
}

export function monthKey(iso: string) {
  return iso.slice(0, 7);
}
export function monthRange(year: number, month1: number): { from: string; to: string } {
  return { from: `${year}-${pad(month1)}-01`, to: `${year}-${pad(month1)}-${pad(daysInMonth(year, month1))}` };
}
export function shiftMonth(year: number, month1: number, delta: number) {
  const t = year * 12 + month1 - 1 + delta;
  return { year: Math.floor(t / 12), month: (t % 12) + 1 };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const shortMonth = (m1: number) => MONTHS[m1 - 1];

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const { y, m, d } = parseISO(iso);
  return `${pad(d)} ${MONTHS[m - 1]} ${y}`;
}
export function fmtDateTime(ms: number | null | undefined): string {
  if (!ms) return '—';
  const dt = new Date(ms);
  return `${fmtDate(toISO(dt))}, ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}
