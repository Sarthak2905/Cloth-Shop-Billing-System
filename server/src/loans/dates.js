// Calendar dates as "YYYY-MM-DD" text. No time zones, no Date objects leaking out,
// so a bill dated the 31st never slips to the 30th or the 1st.
const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDate(text) {
  const m = RE.exec(String(text));
  if (!m) throw new Error(`Invalid date: ${text}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    throw new Error(`Invalid date: ${text}`);
  }
  return { y, m: mo, d };
}

export const isLeapYear = (y) =>
  (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInYear = (y) => (isLeapYear(y) ? 366 : 365);
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

const pad = (n, w = 2) => String(n).padStart(w, "0");
export const formatDate = ({ y, m, d }) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

// whole days since 1970-01-01
export function dayNumber(text) {
  const { y, m, d } = parseDate(text);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

// days from a to b (b later = positive). Interest uses this: a is counted, b is not.
export const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);

export function addDays(text, n) {
  const { y, m, d } = parseDate(text);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return formatDate({
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
  });
}

// Adds months and keeps the ORIGINAL day where the month has it: 31 Jan + 1 month = 28/29 Feb,
// but + 2 months = 31 Mar (it does not drift to the 28th).
export function addMonths(text, n) {
  const { y, m, d } = parseDate(text);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return formatDate({ y: ny, m: nm, d: Math.min(d, daysInMonth(ny, nm)) });
}

export const compareDates = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
