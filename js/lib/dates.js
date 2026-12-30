// Calendar dates are 'YYYY-MM-DD' strings in Sydney time. Maths runs in UTC so daylight saving can't shift a day.
const DAY = 864e5;
const utc = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

export const addDays = (d, n) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (from, to) => Math.round((utc(to) - utc(from)) / DAY);
export const weekday = d => (new Date(utc(d)).getUTCDay() + 6) % 7; // 0 = Monday
export const monday = d => addDays(d, -weekday(d));
export const maxDate = (a, b) => (a > b ? a : b);
export const minDate = (a, b) => (a < b ? a : b);

export function days(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function sydney(instant) {
  const p = Object.fromEntries(parts.formatToParts(new Date(instant)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, time: `${p.hour}:${p.minute}` };
}
export const sydneyDate = instant => sydney(instant).date;
export const sydneyToday = (now = new Date()) => sydney(now).date;

// A session finished just after midnight belongs to the day before.
export function trainingDate(instant, rolloverHour = 3) {
  const s = sydney(instant);
  return s.hour < rolloverHour ? addDays(s.date, -1) : s.date;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const fmt = d => (d ? `${d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}` : '–');
export const fmtYear = d => (d ? `${fmt(d)} ${d.slice(0, 4)}` : '–');
export const fmtDay = d => (d ? `${WEEKDAYS[weekday(d)]} ${fmt(d)}` : '–');
export const fmtTime = instant => { const s = sydney(instant); return `${fmt(s.date)}, ${s.time}`; };
export function ago(d, today) {
  const n = diffDays(d, today);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}
