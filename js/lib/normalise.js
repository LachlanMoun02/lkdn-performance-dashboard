// Turns raw Superset shapes into the dashboard's own records.
import { addDays, diffDays, monday, weekday } from './dates.js';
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

// Superset gives day offsets and an assigned date, but no start date.
// Order of trust: a start date set by the coach, dates in titles, then the assigned week.
// The assigned week is only trusted for a sole block of its kind, or one that already has completions.
export function resolvePrograms(programs, overrides = {}) {
  const kindOfProgram = p => sessionKind(p.workouts[0]?.name ?? '', p.name);
  return programs.map(p => {
    const kind = kindOfProgram(p);
    const dated = p.workouts.map(w => [titleDate(w.name, p.assigned_on), w.day_offset]).filter(([d]) => d);
    const starts = new Set(dated.map(([d, o]) => addDays(d, -o)));
    let start = null, source = null, problem = null;
    if (overrides[p.id]) [start, source] = [overrides[p.id], 'coach'];
    else if (starts.size === 1) [start, source] = [[...starts][0], 'titles'];
    else if (starts.size > 1) problem = 'The dates in its titles disagree';
    else {
      const rivals = programs.filter(q => q !== p && kindOfProgram(q) === kind && monday(q.assigned_on) === monday(p.assigned_on));
      const started = p.workouts.some(w => w.completions?.length);
      if (rivals.length && !started) problem = 'Start date needed: other blocks were assigned the same week';
      else [start, source] = [monday(p.assigned_on), 'assigned week'];
    }
    const sessions = start ? p.workouts.map(w => ({
      id: w.id, title: plainText(w.name), date: addDays(start, w.day_offset), kind: sessionKind(w.name, p.name),
    })) : [];
    const wrong = sessions.filter(s => s.kind !== 'onboarding' && titleWeekday(s.title) !== null && titleWeekday(s.title) !== weekday(s.date)).length;
    if (wrong) problem = `${wrong} of ${sessions.length} sessions fall on a different weekday to their title`;
    return { id: p.id, name: plainText(p.name), kind, assigned_on: p.assigned_on, start_on: start, start_source: source, problem, sessions };
  });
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
    if (r.steps != null) cur.steps = Math.max(cur.steps ?? 0, r.steps);
  }
  return [...byDay.values()];
}
