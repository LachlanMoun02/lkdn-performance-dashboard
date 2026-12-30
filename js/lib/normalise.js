// Turns raw Superset shapes into the dashboard's own records.
import { addDays, diffDays, monday } from './dates.js';
import { DEFAULTS } from './settings.js';

export const plainText = s => String(s ?? '').normalize('NFKC').trim();

const WD = { MON: 0, TUE: 1, TUES: 1, WED: 2, THU: 3, THUR: 3, THURS: 3, FRI: 4, SAT: 5, SUN: 6 };
const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

export function titleWeekday(title) {
  const m = plainText(title).toUpperCase().match(/^(MON|TUES?|WED|THU(?:RS?)?|FRI|SAT|SUN)\b/);
  return m ? WD[m[1]] : null;
}
// "MON 4 JAN - Lower" carries its own date. The year is whichever lands closest to the assigned date.
export function titleDate(title, near) {
  const m = plainText(title).toUpperCase().match(/^(?:MON|TUES?|WED|THU(?:RS?)?|FRI|SAT|SUN)\s+(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/);
  if (!m) return null;
  const y = +near.slice(0, 4);
  return [y - 1, y, y + 1]
    .map(v => `${v}-${String(MON[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`)
    .sort((a, b) => Math.abs(diffDays(near, a)) - Math.abs(diffDays(near, b)))[0];
}

export function sessionKind(title, program = '') {
  const t = plainText(title);
  if (/start here|how your coaching works|nutrition plan/i.test(`${t} ${plainText(program)}`)) return 'onboarding';
  if (/\brunning\b/i.test(plainText(program))) return 'run';
  if (/\bgym\b/i.test(plainText(program))) return 'gym';
  if (/upper|lower|full body|push|pull|strength|hyrox/i.test(t)) return 'gym';
  return /\brun\b|tempo|interval|threshold|shakeout|strides|\d\s?km\b/i.test(t) ? 'run' : 'gym';
}

// Where each session falls. Clients are told to train on the day in the title, so the title decides.
// Offsets are either real days from the start, or just the order within each week ("MON, TUES, THUR" as 7, 8, 9).
function layout(workouts) {
  const named = workouts.map(w => [w.day_offset, titleWeekday(w.name)]).filter(([, wd]) => wd !== null).sort((a, b) => a[0] - b[0]);
  const anchors = new Set(named.map(([o, wd]) => (((wd - o) % 7) + 7) % 7));
  if (anchors.size <= 1) return { slots: false, anchor: [...anchors][0] ?? 0 };
  const ordered = named.every(([o, wd], i) => !i || Math.floor(o / 7) !== Math.floor(named[i - 1][0] / 7) || wd >= named[i - 1][1]);
  return { slots: true, anchor: 0, problem: ordered ? null : 'The days in its titles are out of order' };
}
const week = offset => 7 * Math.floor(offset / 7);

// Superset gives an assigned date but no start date.
// Order of trust: dates in titles, then the assigned week.
// The assigned week is only trusted for a sole block of its kind, or one that already has completions.
// A program with a problem still gets provisional dates, so its sessions can move once the coach sets the real start.
export function resolvePrograms(programs) {
  const kindOfProgram = p => sessionKind(p.workouts[0]?.name ?? '', p.name);
  return programs.map(p => {
    const kind = kindOfProgram(p), { slots, anchor, problem: muddled } = layout(p.workouts);
    const starts = new Set(p.workouts.map(w => [titleDate(w.name, p.assigned_on), w.day_offset]).filter(([d]) => d)
      .map(([d, o]) => (slots ? addDays(monday(d), -week(o)) : addDays(d, -o))));
    let start = addDays(monday(p.assigned_on), anchor), source = 'assigned week', problem = muddled ?? null;
    if (problem) { /* no date is safe to use */ }
    else if (starts.size === 1) [start, source] = [[...starts][0], 'titles'];
    else if (starts.size > 1) problem = 'The dates in its titles disagree';
    else {
      const rivals = programs.filter(q => q !== p && kindOfProgram(q) === kind && monday(q.assigned_on) === monday(p.assigned_on));
      const started = p.workouts.some(w => w.completions?.length);
      if (rivals.length && !started) problem = 'Start date needed: other blocks were assigned the same week';
    }
    const sessions = p.workouts.map(w => {
      const wd = titleWeekday(w.name);
      return { id: w.id, title: plainText(w.name), kind: sessionKind(w.name, p.name),
        date: slots && wd !== null ? addDays(monday(start), week(w.day_offset) + wd) : addDays(start, w.day_offset) };
    });
    return { id: p.id, name: plainText(p.name), kind, assigned_on: p.assigned_on, start_on: start, start_source: source, problem, sessions };
  });
}

// Moves a program to the start date the coach set. Sessions named after a weekday keep it, so they move by whole weeks.
export function moveSessions(sessions, from, to) {
  const shift = sessions.some(s => titleWeekday(s.title) !== null) ? diffDays(monday(from), monday(to)) : diffDays(from, to);
  return shift ? sessions.map(s => ({ ...s, date: addDays(s.date, shift) })) : sessions;
}

export function toKg(text) {
  const m = String(text ?? '').match(/^\s*(\d+(?:\.\d+)?)\s*(kg|lbs?)\s*$/i);
  if (!m) return null;
  const n = +m[1];
  return { kg: /^l/i.test(m[2]) ? Math.round(n * 0.45359237 * 100) / 100 : n, original: String(text).trim() };
}

export function parseAmount(text) {
  const m = String(text ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*(m|km|s|min)?$/i);
  return m ? { value: +m[1], unit: (m[2] || 'reps').toLowerCase() } : null;
}

// Some prescriptions give every set its own weight.
export const plannedKg = (p, i) => (p?.weights_kg ? p.weights_kg[i] : p?.weight_kg) ?? null;

export function comparedToPlan(prescribedKg, actualKg, s = DEFAULTS) {
  if (prescribedKg == null || actualKg == null) return null;
  const slack = Math.max(s.load_tolerance_kg, prescribedKg * s.load_tolerance_pct / 100);
  const diff = actualKg - prescribedKg;
  return Math.abs(diff) <= slack + 1e-9 ? 'on' : diff > 0 ? 'above' : 'below';
}

// Warm-ups, supersets and cool-downs arrive as groups with exercises inside.
export function flattenExercises(list, group = 'main') {
  return (list ?? []).flatMap(e => e.exercises
    ? flattenExercises(e.exercises, e.group === 'warmup' || e.group === 'cooldown' ? e.group : group)
    : [{ ...e, group }]);
}

const FAMILY = t => (/run/i.test(t) ? 'run' : /strength|gym|weight/i.test(t) ? 'gym' : /walk/i.test(t) ? 'walk' : 'other');
export const activityKind = a => FAMILY(a.type);
const TRUST = { garmin: 0, oura: 1, apple_health: 2 };

// The same run can arrive from Garmin and again through Apple Health. Keep the direct one.
export function dedupeActivities(list) {
  const kept = [];
  for (const a of [...list].sort((x, y) => (TRUST[x.source] ?? 9) - (TRUST[y.source] ?? 9))) {
    const twin = kept.find(k => k.client_id === a.client_id && k.date === a.date && activityKind(k) === activityKind(a)
      && k.source !== a.source && Math.abs(k.minutes - a.minutes) <= Math.max(3, k.minutes * 0.1));
    if (twin) twin.also_from = [...(twin.also_from ?? []), a.source];
    else kept.push({ ...a });
  }
  return kept;
}

// One record per client and day. Direct sources win; steps take the highest reading because the count only grows.
export function mergeRecovery(rows) {
  const byDay = new Map();
  for (const r of [...rows].sort((x, y) => (TRUST[x.source] ?? 9) - (TRUST[y.source] ?? 9))) {
    const key = `${r.client_id}|${r.date}`;
    const cur = byDay.get(key);
    if (!cur) { byDay.set(key, { ...r }); continue; }
    for (const f of ['sleep_h', 'resting_hr', 'hrv', 'active_kcal']) if (cur[f] == null && r[f] != null) cur[f] = r[f];
    if (r.steps != null && cur.steps != null && r.steps !== cur.steps) cur.steps_other = Math.min(cur.steps, r.steps);
    if (r.steps != null && r.steps > (cur.steps ?? -1)) [cur.steps, cur.steps_source] = [r.steps, r.source];
  }
  return [...byDay.values()];
}
